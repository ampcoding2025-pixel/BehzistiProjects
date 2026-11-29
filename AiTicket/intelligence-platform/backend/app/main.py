from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.config import get_settings
from app.db.app_db import init_app_db

settings = get_settings()
init_app_db(settings)

app = FastAPI(
    title="AiTicket Organizational Intelligence API",
    version="0.1.0",
    description=(
        "FastAPI intelligence layer over Behzisti Didban (read-only) + app DB for Plan/Act. "
        "LLM is optional and receives aggregates only."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)


@app.get("/")
def root():
    return {
        "service": "aiticket-intelligence-api",
        "docs": "/docs",
        "health": "/health",
    }
