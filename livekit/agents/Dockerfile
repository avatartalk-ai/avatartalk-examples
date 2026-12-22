FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim

ENV PYTHONUNBUFFERED=1
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY agent_worker.py ./
CMD ["uv", "run", "--frozen", "--no-dev", "python", "agent_worker.py", "start"]
