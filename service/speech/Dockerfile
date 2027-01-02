# syntax=docker/dockerfile:1
#   docker build service/speech
FROM python:3.13-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /bin/uv
# The venv is built where it will run: its scripts start with an absolute path to its python.
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never UV_PROJECT_ENVIRONMENT=/app/.venv
WORKDIR /src
COPY pyproject.toml uv.lock README.md ./
COPY src/ src/
RUN uv sync --locked --no-dev --no-editable

# HolosTTS (MIT), 323 MB. The same files are checked again at the start (voice.py).
FROM scratch AS model
ARG FROM=https://huggingface.co/patriotyk/HolosTTS/resolve/5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f/onnx-int8
ADD --chmod=444 --checksum=sha256:1dbb302b305c57c40a77d08b512214fa1714561aba9dda188b45da2e79d1b1a9 $FROM/encoder.onnx /models/
ADD --chmod=444 --checksum=sha256:2d2b33b32bf5584c837af24c4c8b4cf4f7a0370256ea72908a4cc3216d2f650c $FROM/prosody.onnx /models/
ADD --chmod=444 --checksum=sha256:e112001b5d1bb3849545e8df814cfdeb1060eabeb3e60e197e7d1c3cbbd925c3 $FROM/decoder.onnx /models/
ADD --chmod=444 --checksum=sha256:a9480fa95168180683d5502694227ffa6518743f3ef2352ae02aac46bb6c407d $FROM/holos_onnx.json /models/
ADD --chmod=444 --checksum=sha256:5124ef2311e03c89228cc62ffdf8cefd88f8c07f0d8161063a03538af8f1b436 $FROM/voices.npz /models/

FROM python:3.13-slim AS runtime
RUN useradd --uid 10001 --no-create-home speech
COPY --from=model /models /models
COPY --from=build /app/.venv /app/.venv
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1 PORT=8080
EXPOSE 8080
USER 10001
ENTRYPOINT ["speech"]
