# LocalWOW as a container: docker compose up -d
FROM python:3.12-slim

# Optional helper programs that unlock more tools:
#   LibreOffice (Office/Visio to PDF), Ghostscript (EPS), FFmpeg (video/audio),
#   Chromium (HTML/URL to PDF), Tesseract (OCR), fonts so converted documents look right,
#   network helpers (ping, traceroute, ip, showmount, MAC vendor list) for the network and server tools,
#   7-Zip and unar to open RAR archives, smartmontools (disk health) and whois.
RUN apt-get update && apt-get install -y --no-install-recommends \
        libreoffice-writer libreoffice-calc libreoffice-impress libreoffice-draw \
        ghostscript ffmpeg chromium \
        tesseract-ocr tesseract-ocr-deu tesseract-ocr-eng tesseract-ocr-fra tesseract-ocr-spa tesseract-ocr-ita \
        fonts-dejavu fonts-liberation fonts-noto-core fonts-noto-color-emoji \
        iputils-ping traceroute iproute2 nfs-common ieee-data 7zip unar smartmontools whois gnupg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .

ENV HOST=0.0.0.0 \
    PORT=5000 \
    FFMPEG=/usr/bin/ffmpeg \
    LOCALWOW_DATA=/data \
    PYTHONUNBUFFERED=1 \
    HOME=/tmp \
    HF_HOME=/data/models/huggingface
RUN mkdir -p /data
VOLUME /data
EXPOSE 5000
CMD ["python", "app.py"]
