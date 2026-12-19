// SMB & NFS Share Tester: step-by-step check of a network share.
(() => {
  const { T, esc, post } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-split"><div class="card-panel x-stack">
      <div class="x-tabs"><button type="button" class="tab-btn active" data-p="smb">SMB / Windows</button><button type="button" class="tab-btn" data-p="nfs">NFS</button></div>
      <div class="x-fields"><label class="wide">${T("Server")}<input type="text" class="st-host" placeholder="nas.local / 192.168.1.20"></label>
        <label class="smb">${T("User name")}<input type="text" class="st-user" autocomplete="off" placeholder="${T("empty = guest")}"></label>
        <label class="smb">${T("Password")}<input type="password" class="st-pw" autocomplete="new-password"></label>
        <label class="smb">${T("Domain (optional)")}<input type="text" class="st-dom" placeholder="WORKGROUP"></label>
        <label class="smb">${T("Share to test (optional)")}<input type="text" class="st-share" placeholder="public"></label>
        <label class="check smb wide"><input type="checkbox" class="st-write"> ${T("Also test writing (creates and deletes a small file)")}</label></div>
      <button type="button" class="btn primary st-go">${T("Test")}</button>
      <p class="hint-line">${T("The test runs from the LocalWOW server. The password is only used for this test and not stored.")}</p></div>
    <div class="card-panel x-stack"><h3>${T("Result")}</h3><div class="st-out"><p class="hint-line">${T("Enter a server and press Test.")}</p></div></div></div>`;
  const $ = s => root.querySelector(s);
  let proto = "smb";
  root.querySelectorAll("[data-p]").forEach(b => b.addEventListener("click", () => {
    proto = b.dataset.p; root.querySelectorAll("[data-p]").forEach(x => x.classList.toggle("active", x === b));
    root.querySelectorAll(".smb").forEach(x => { x.hidden = proto !== "smb"; });
  }));
  $(".st-go").addEventListener("click", async () => {
    $(".st-go").disabled = true; $(".st-out").innerHTML = `<p class="hint-line">${T("Testing…")}</p>`;
    try {
      const j = await post("/api/x/share-tester/test", { protocol: proto, host: $(".st-host").value, user: $(".st-user").value, password: $(".st-pw").value,
        domain: $(".st-dom").value, share: $(".st-share").value, write: $(".st-write").checked ? "on" : "" });
      $(".st-out").innerHTML = `<div class="st-steps">${j.steps.map(s => `<div class="st-step"><span class="x-dot ${s.ok === true ? "ok" : s.ok === false ? "bad" : "warn"}"></span>
        <div><b>${esc(T(s.step))}</b><div class="x-muted">${esc(s.detail)}</div>${s.shares ? `<div class="ik-chips">${s.shares.map(x => `<button type="button" class="tab-btn" data-share="${esc(x.split(" – ")[0].split(" ")[0])}">${esc(x)}</button>`).join("")}</div>` : ""}</div></div>`).join("")}</div>`;
    } catch (e) { $(".st-out").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
    finally { $(".st-go").disabled = false; }
  });
  root.addEventListener("click", e => { if (e.target.dataset.share && proto === "smb") { $(".st-share").value = e.target.dataset.share; window.Color.toast(T("Press Test again to check this share.")); } });
})();
