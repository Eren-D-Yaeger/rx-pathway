FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN g++ -O3 -std=c++17 core/rx_graph.cpp -o core/rx_graph.exe
RUN pip install --no-cache-dir fastapi uvicorn pydantic pytest httpx
EXPOSE 8000
CMD ["uvicorn", "backend.app:app", "--host", "0.0.0.0", "--port", "8000"]
