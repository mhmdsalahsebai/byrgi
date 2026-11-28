# Kimi K3 (2.78T params) on CPU via https://github.com/FareedKhan-dev/kimi-k3-in-c,
# behind a small OpenAI-compatible API (server.py). Used by the "Kimi K3 in C"
# quick-start template. Built and pushed by .github/workflows/kimi-k3-c-image.yml.
#
# The image holds only the engine; weights (1.56 TB) and the packed trunk
# (109 GB) are fetched on first start into the volume mounted at /models.

FROM debian:bookworm-slim AS build
ARG K3_REF=v2.0.0
ARG K3_COMMIT=6cffb4113bd420627256471b4745cf8b51051e21
RUN apt-get update && apt-get install -y --no-install-recommends build-essential git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch "$K3_REF" https://github.com/FareedKhan-dev/kimi-k3-in-c /src \
    && test "$(git -C /src rev-parse HEAD)" = "$K3_COMMIT"
WORKDIR /src
# portable: AVX2+FMA on x86-64 instead of -march=native, so the image runs on any recent CPU.
RUN make portable -j"$(nproc)" && ./bin/k3 --help >/dev/null

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 python3 python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/hf && /opt/hf/bin/pip install --no-cache-dir "huggingface_hub[cli]>=1,<2" \
    && useradd --uid 10001 --create-home k3 \
    && mkdir -p /models && chown k3:k3 /models
COPY --from=build /src/bin/k3 /usr/local/bin/k3
COPY --from=build /src/scripts /opt/k3/scripts
COPY --from=build /src/tools /opt/k3/tools
COPY server.py /opt/k3/server.py
ENV PATH=/opt/hf/bin:$PATH \
    K3_MODEL_DIR=/models/k3model \
    K3_TRUNK_DIR=/models/k3trunk \
    K3_PRESET=desktop \
    PYTHONUNBUFFERED=1
USER k3
VOLUME /models
EXPOSE 8000
ENTRYPOINT ["python3", "/opt/k3/server.py"]
