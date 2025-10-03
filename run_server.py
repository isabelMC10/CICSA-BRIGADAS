import uvicorn
import os

# Debe coincidir con frontend
os.environ.setdefault("API_TOKEN", "supersecreto")

if __name__ == "__main__":
    uvicorn.run("backend.main:app", host="0.0.0.0", port=8000, reload=True)
