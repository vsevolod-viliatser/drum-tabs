FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg git && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# CPU-only torch wheels (on x86 the default index would pull CUDA builds)
RUN pip install --no-cache-dir torch torchaudio --index-url https://download.pytorch.org/whl/cpu
COPY requirements.ml.txt .
RUN pip install --no-cache-dir -r requirements.ml.txt
COPY worker ./worker
# model weights (Demucs, beat-this) download here on first use; mounted as a volume
ENV TORCH_HOME=/models HF_HOME=/models/hf PYTHONUNBUFFERED=1
CMD ["python", "-m", "worker", "separator"]
