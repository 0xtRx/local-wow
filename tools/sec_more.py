"""Security tools, batch 6: password auditor and TOTP codes (browser), SSH key generator and GPG
encrypt / sign (server; GPG uses the gpg program with a throwaway keyring per request)."""
from __future__ import annotations

import base64
import hashlib
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from flask import Blueprint, jsonify, request

from .registry import Tool, ToolError, register
from .webutil import api

bp = Blueprint("sec_more", __name__)


# ---------------------------------------------------------------------------
# SSH keys
# ---------------------------------------------------------------------------
def _fingerprints(pub_blob: bytes) -> dict:
    sha = base64.b64encode(hashlib.sha256(pub_blob).digest()).decode().rstrip("=")
    md5 = hashlib.md5(pub_blob).hexdigest()  # noqa: S324 - shown for old tools that still print MD5
    return {"sha256": f"SHA256:{sha}", "md5": "MD5:" + ":".join(md5[i:i + 2] for i in range(0, 32, 2))}


def randomart(pub_blob: bytes, title: str, bits: str) -> str:
    """The OpenSSH 'drunken bishop' picture for a key (from the SHA-256 fingerprint, like ssh-keygen -lv)."""
    w, h = 17, 9
    field = [[0] * w for _ in range(h)]
    x, y = w // 2, h // 2
    sx, sy = x, y
    for byte in hashlib.sha256(pub_blob).digest():
        for _ in range(4):
            x += 1 if byte & 1 else -1
            y += 1 if byte & 2 else -1
            x, y = max(0, min(w - 1, x)), max(0, min(h - 1, y))
            field[y][x] += 1
            byte >>= 2
    chars = " .o+=*BOX@%&#/^"
    head = f"[{title} {bits}]"
    out = ["+" + head.center(w, "-")[:w] + "+"]
    for r in range(h):
        row = ""
        for c in range(w):
            if (c, r) == (sx, sy):
                row += "S"
            elif (c, r) == (x, y):
                row += "E"
            else:
                row += chars[min(field[r][c], len(chars) - 1)]
        out.append("|" + row + "|")
    out.append("+" + "[SHA256]".center(w, "-") + "+")
    return "\n".join(out)


def generate_ssh(kind: str, bits: int, comment: str, passphrase: str, fmt: str) -> dict:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec, ed25519, rsa

    if kind == "ed25519":
        key, label = ed25519.Ed25519PrivateKey.generate(), ("ED25519", "256")
    elif kind == "ecdsa":
        curve = {256: ec.SECP256R1(), 384: ec.SECP384R1(), 521: ec.SECP521R1()}.get(bits, ec.SECP256R1())
        key, label = ec.generate_private_key(curve), ("ECDSA", str(curve.key_size))
    elif kind == "rsa":
        if bits not in (2048, 3072, 4096):
            raise ToolError("RSA keys can be 2048, 3072 or 4096 bits.")
        key, label = rsa.generate_private_key(public_exponent=65537, key_size=bits), ("RSA", str(bits))
    else:
        raise ToolError("Unknown key type.")
    enc = serialization.BestAvailableEncryption(passphrase.encode()) if passphrase else serialization.NoEncryption()
    pem_fmt = {"openssh": serialization.PrivateFormat.OpenSSH, "pkcs8": serialization.PrivateFormat.PKCS8,
               "pem": serialization.PrivateFormat.PKCS8 if kind == "ed25519" else serialization.PrivateFormat.TraditionalOpenSSL}.get(fmt, serialization.PrivateFormat.OpenSSH)
    private = key.private_bytes(serialization.Encoding.PEM, pem_fmt, enc).decode()
    pub = key.public_key().public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH).decode()
    comment = re.sub(r"[\r\n]", " ", comment).strip()
    if comment:
        pub += " " + comment
    blob = base64.b64decode(pub.split()[1])
    return {"private": private, "public": pub, **_fingerprints(blob), "art": randomart(blob, label[0], label[1]), "type": pub.split()[0], "bits": label[1]}


def inspect_public(text: str) -> list[dict]:
    from cryptography.hazmat.primitives.serialization import load_ssh_public_key

    out = []
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        m = re.search(r"((?:ssh|ecdsa|sk)-[\w@.-]+)\s+([A-Za-z0-9+/=]+)(?:\s+(.*))?$", line)
        if not m:
            out.append({"line": line[:80], "error": "Not an SSH public key."})
            continue
        try:
            blob = base64.b64decode(m.group(2))
            key = load_ssh_public_key(f"{m.group(1)} {m.group(2)}".encode())
            bits = getattr(key, "key_size", None) or (256 if "ed25519" in m.group(1) else None)
        except Exception as exc:  # noqa: BLE001
            out.append({"line": line[:80], "error": f"Can't read this key: {exc}"})
            continue
        opts = line[:m.start()].strip()
        weak = ("rsa" in m.group(1) and bits and bits < 2048) or m.group(1) == "ssh-dss"
        out.append({"type": m.group(1), "bits": bits, "comment": m.group(3) or "", "options": opts, "weak": bool(weak), **_fingerprints(blob)})
    if not out:
        raise ToolError("Paste one or more public keys (e.g. your authorized_keys file).")
    return out


@bp.post("/api/x/ssh-keygen/generate")
@api
def ssh_generate():
    f = request.form
    if f.get("passphrase", "") != f.get("passphrase2", f.get("passphrase", "")):
        raise ToolError("The passphrases are not the same.")
    return jsonify(generate_ssh(f.get("type", "ed25519"), int(f.get("bits") or 0), f.get("comment", ""), f.get("passphrase", ""), f.get("format", "openssh")))


@bp.post("/api/x/ssh-keygen/inspect")
@api
def ssh_inspect():
    return jsonify(keys=inspect_public(request.form.get("text", "")))


@bp.post("/api/x/totp/qr")
@api
def totp_qr():
    """Read otpauth:// links from a QR code screenshot (nothing is stored)."""
    import cv2
    import numpy as np

    ups = [u for u in request.files.getlist("file") if u and u.filename]
    if not ups:
        raise ToolError("Choose a picture with a QR code.")
    img = cv2.imdecode(np.frombuffer(ups[0].read(), np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ToolError("The picture could not be read.")
    found = []
    det = cv2.QRCodeDetector()
    for im in (img, cv2.resize(img, None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST)):
        try:
            ok, texts, _, _ = det.detectAndDecodeMulti(im)
            found += [t for t in (texts if ok else []) if t]
        except cv2.error:
            pass
        if not found:
            t = det.detectAndDecode(im)[0]
            if t:
                found.append(t)
        if found:
            break
    if not found:
        raise ToolError("No QR code found in the picture.")
    return jsonify(texts=list(dict.fromkeys(found)))


# ---------------------------------------------------------------------------
# GPG: every call gets a fresh, temporary keyring that is deleted afterwards.
# ---------------------------------------------------------------------------
def find_gpg() -> str | None:
    return shutil.which("gpg") or shutil.which("gpg2")


class Gpg:
    def __init__(self):
        exe = find_gpg()
        if not exe:
            raise ToolError("GPG is not installed on the server. Install it with: sudo apt install gnupg")
        self.exe = exe
        self.home = tempfile.mkdtemp(prefix="localwow-gpg-")
        os.chmod(self.home, 0o700)

    def __enter__(self):
        return self

    def __exit__(self, *a):
        subprocess.run(["gpgconf", "--homedir", self.home, "--kill", "all"], capture_output=True) if shutil.which("gpgconf") else None
        shutil.rmtree(self.home, ignore_errors=True)

    def run(self, args: list[str], data: bytes | None = None, passphrase: str | None = None, check: bool = True) -> subprocess.CompletedProcess:
        cmd = [self.exe, "--homedir", self.home, "--batch", "--yes", "--no-tty", "--status-fd", "2", "--trust-model", "always"]
        pass_fd = None
        if passphrase is not None:
            r, w = os.pipe()
            os.write(w, passphrase.encode() + b"\n")
            os.close(w)
            pass_fd = r
            cmd += ["--pinentry-mode", "loopback", "--passphrase-fd", str(r)]
        try:
            p = subprocess.run(cmd + args, input=data, capture_output=True, timeout=120, pass_fds=(pass_fd,) if pass_fd else ())
        finally:
            if pass_fd:
                os.close(pass_fd)
        if check and p.returncode != 0:
            raise ToolError(_gpg_error(p.stderr.decode(errors="replace")))
        return p

    def import_keys(self, armored: str) -> list[dict]:
        if not armored.strip():
            return []
        p = self.run(["--import"], armored.encode(), check=False)
        if b"IMPORT_OK" not in p.stderr and b"IMPORTED" not in p.stderr:
            raise ToolError("The key could not be read. Paste the whole block including the BEGIN/END lines.")
        return self.list_keys(secret="PRIVATE KEY" in armored or "SECRET KEY" in armored)

    def list_keys(self, secret: bool = False) -> list[dict]:
        out = self.run(["--with-colons", "--fingerprint", "--list-secret-keys" if secret else "--list-keys"]).stdout.decode(errors="replace")
        keys, cur = [], None
        for line in out.splitlines():
            f = line.split(":")
            if f[0] in ("pub", "sec"):
                cur = {"keyid": f[4], "algo": {"1": "RSA", "17": "DSA", "18": "ECDH", "19": "ECDSA", "22": "EdDSA"}.get(f[3], f[3]), "bits": f[2],
                       "created": int(f[5] or 0), "expires": int(f[6] or 0), "uids": [], "fingerprint": "", "secret": f[0] == "sec",
                       "revoked": f[1] == "r", "expired": f[1] == "e"}
                keys.append(cur)
            elif f[0] == "fpr" and cur and not cur["fingerprint"]:
                cur["fingerprint"] = f[9]
            elif f[0] == "uid" and cur:
                cur["uids"].append(f[9])
        return keys


def _gpg_error(err: str) -> str:
    if "BAD_PASSPHRASE" in err or "Bad passphrase" in err:
        return "Wrong passphrase for the private key."
    if "NO_SECKEY" in err or "No secret key" in err:
        return "No matching private key: this message was encrypted for a different key."
    if "NODATA" in err or "no valid OpenPGP data" in err:
        return "No OpenPGP data found. Paste the whole message including the BEGIN/END lines."
    if "INV_RECP" in err or "unusable public key" in err:
        return "A recipient key can't be used for encryption (expired, revoked or sign-only)."
    if "DECRYPTION_FAILED" in err:
        return "Decryption failed. Check the password or key."
    last = [l for l in err.splitlines() if l.startswith("gpg:")]
    return "GPG: " + (last[-1][4:].strip() if last else "the operation failed.")


def _verify_info(err: str, keys: list[dict]) -> dict:
    names = {k["fingerprint"][-16:]: (k["uids"] or [""])[0] for k in keys}
    m_good = re.search(r"GOODSIG (\w+) (.*)", err)
    m_bad = re.search(r"BADSIG (\w+) (.*)", err)
    m_err = re.search(r"ERRSIG (\w+)", err)
    m_valid = re.search(r"VALIDSIG (\w+) (\S+) (\d+)", err)
    if m_good:
        return {"status": "good", "by": m_good.group(2), "keyid": m_good.group(1), "fingerprint": m_valid.group(1) if m_valid else "",
                "time": int(m_valid.group(3)) if m_valid else 0}
    if m_bad:
        return {"status": "bad", "by": m_bad.group(2), "keyid": m_bad.group(1)}
    if m_err:
        return {"status": "unknown", "keyid": m_err.group(1), "by": names.get(m_err.group(1), "")}
    return {"status": "none"}


@bp.post("/api/x/gpg/generate")
@api
def gpg_generate():
    f = request.form
    name, email = f.get("name", "").strip(), f.get("email", "").strip()
    if not name and not email:
        raise ToolError("Enter a name or an e-mail address.")
    uid = f"{name} <{email}>" if email else name
    algo = {"ed25519": "ed25519/cert,sign+cv25519/encr", "rsa4096": "rsa4096", "rsa3072": "rsa3072"}.get(f.get("algo", "ed25519"), "ed25519")
    expire = {"0": "never", "1": "1y", "2": "2y", "5": "5y"}.get(f.get("expire", "2"), "2y")
    pw = f.get("passphrase", "")
    with Gpg() as g:
        if algo.startswith("ed25519"):
            g.run(["--quick-gen-key", uid, "ed25519", "cert,sign", expire], passphrase=pw)
            fpr = g.list_keys(secret=True)[0]["fingerprint"]
            g.run(["--quick-add-key", fpr, "cv25519", "encr", expire], passphrase=pw)
        else:
            g.run(["--quick-gen-key", uid, algo, "default", expire], passphrase=pw)
            fpr = g.list_keys(secret=True)[0]["fingerprint"]
        pub = g.run(["--armor", "--export", fpr]).stdout.decode()
        sec = g.run(["--armor", "--export-secret-keys", fpr], passphrase=pw).stdout.decode()
        rev_file = Path(g.home) / "openpgp-revocs.d" / f"{fpr}.rev"
        rev = rev_file.read_text().replace(":-----BEGIN", "-----BEGIN") if rev_file.exists() else ""
        info = g.list_keys(secret=True)[0]
    return jsonify(public=pub, secret=sec, revoke=rev, key=info)


@bp.post("/api/x/gpg/inspect")
@api
def gpg_inspect():
    with Gpg() as g:
        keys = g.import_keys(request.form.get("key", ""))
    return jsonify(keys=keys)


@bp.post("/api/x/gpg/run")
@api
def gpg_run():
    f = request.form
    action = f.get("action")
    text = f.get("text", "")
    ups = [u for u in request.files.getlist("file") if u and u.filename]
    data = ups[0].read() if ups else text.encode()
    fname = ups[0].filename if ups else ""
    if not data:
        raise ToolError("Type a message or choose a file.")
    if len(data) > 200 * 1024 * 1024:
        raise ToolError("Files up to 200 MB are supported.")
    armor = f.get("armor", "1") == "1" or not ups
    pw = f.get("passphrase", "")
    with Gpg() as g:
        pubs = g.import_keys(f.get("public_keys", "")) if f.get("public_keys", "").strip() else []
        sec = g.import_keys(f.get("secret_key", "")) if f.get("secret_key", "").strip() else []
        signer = [k for k in sec if k["secret"]]
        args = ["--armor"] if armor else []
        if action in ("sign", "clearsign", "detach") or (action == "encrypt" and f.get("sign") == "1" and f.get("mode", "keys") == "keys"):
            if not signer:
                raise ToolError("Add your private key to sign.")
            args += ["--local-user", signer[0]["fingerprint"]]
        if action == "encrypt":
            mode = f.get("mode", "keys")
            if mode == "password":
                if not f.get("sym_password"):
                    raise ToolError("Enter a password.")
                args = (["--armor"] if armor else []) + ["--symmetric", "--cipher-algo", "AES256"]
                p = g.run(args, data, passphrase=f.get("sym_password"))
            else:
                rec = [k for k in (pubs + sec) if not k["revoked"]]
                if not rec:
                    raise ToolError("Add at least one recipient's public key.")
                for k in {k["fingerprint"]: k for k in rec}.values():
                    args += ["--recipient", k["fingerprint"]]
                if f.get("self") == "1" and signer:
                    args += ["--recipient", signer[0]["fingerprint"]]
                p = g.run(args + ["--encrypt"] + (["--sign"] if f.get("sign") == "1" else []), data, passphrase=pw if f.get("sign") == "1" else None)
            ext = ".asc" if armor else ".gpg"
        elif action == "decrypt":
            sym = f.get("sym_password", "")
            p = g.run(["--decrypt"], data, passphrase=pw or sym or "", check=False)
            if p.returncode != 0 and not p.stdout:
                raise ToolError(_gpg_error(p.stderr.decode(errors="replace")))
            ver = _verify_info(p.stderr.decode(errors="replace"), pubs + sec)
            out = p.stdout
            name = re.sub(r"\.(gpg|asc|pgp)$", "", fname) if fname else "decrypted.txt"
            try:
                return jsonify(text=out.decode("utf-8"), signature=ver, name=name)
            except UnicodeDecodeError:
                return jsonify(base64=base64.b64encode(out).decode(), signature=ver, name=name)
        elif action == "sign":
            p = g.run(args + ["--sign"], data, passphrase=pw)
            ext = ".asc" if armor else ".gpg"
        elif action == "clearsign":
            p = g.run(["--clearsign", "--local-user", signer[0]["fingerprint"]], data, passphrase=pw)
            ext = ".asc"
        elif action == "detach":
            p = g.run(args + ["--detach-sign"], data, passphrase=pw)
            ext = ".asc" if armor else ".sig"
        elif action == "verify":
            sig = f.get("signature", "").strip()
            if sig:
                tmp = Path(g.home) / "sig.asc"
                tmp.write_text(sig)
                dataf = Path(g.home) / "data.bin"
                dataf.write_bytes(data)
                p = g.run(["--verify", str(tmp), str(dataf)], check=False)
            else:
                p = g.run(["--verify"], data, check=False)
            ver = _verify_info(p.stderr.decode(errors="replace"), pubs + sec)
            if ver["status"] == "none":
                raise ToolError(_gpg_error(p.stderr.decode(errors="replace")))
            return jsonify(signature=ver)
        else:
            raise ToolError("Unknown action.")
    out = p.stdout
    name = (fname or "message.txt") + ext
    if armor:
        return jsonify(text=out.decode(), name=name)
    return jsonify(base64=base64.b64encode(out).decode(), name=name)


# ---------------------------------------------------------------------------
for slug, group, name, icon, desc, long in [
    ("password-audit", "Passwords", "Password Strength Auditor", "shield", "Check how strong passwords really are, also a whole password-manager export",
     "Finds common passwords, keyboard patterns, dates, repeats and names, and estimates the time to crack. Import a CSV export from "
     "Bitwarden, 1Password, KeePass, Chrome or Firefox to find weak and reused passwords. Everything stays in your browser; the optional "
     "leak check sends only the first 5 characters of a hash (k-anonymity)."),
    ("totp", "Passwords", "TOTP / 2FA Code Generator", "clock", "Two-factor codes for your accounts, like an authenticator app",
     "Add accounts with the secret or an otpauth:// link, or read a QR code from a screenshot. Codes refresh live. Secrets are stored in this "
     "browser and can be locked with a passphrase. Also good for testing your own 2FA setup."),
    ("ssh-keygen", "Encryption", "SSH Key Generator", "key", "Make Ed25519, ECDSA or RSA SSH keys and inspect public keys",
     "Creates a key pair with optional passphrase, shows the SHA256 fingerprint and randomart, and gives you the ssh-copy-id and "
     "authorized_keys lines. Paste an authorized_keys file to see all fingerprints and find weak keys."),
    ("gpg", "Encryption", "GPG Encrypt & Sign", "lock", "Encrypt, decrypt, sign and verify with OpenPGP (GPG) keys",
     "Generate key pairs, keep public keys in a browser keyring, encrypt messages or files for one or more people, sign and check signatures. "
     "Uses GnuPG on the server with a throwaway keyring for every action, so no keys are stored there."),
]:
    register(Tool(slug, name, "security", desc, [], None, group=group, icon=icon, page="app", needs_files=False, multiple=False, long_description=long,
                  requires="GnuPG" if slug == "gpg" else ""))
