# backend/main.py
import os
from datetime import datetime
from typing import List, Optional

from fastapi import FastAPI, Depends, Header, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from sqlalchemy import Column, Integer, Float, String, DateTime, create_engine, ForeignKey, Text
from sqlalchemy.orm import sessionmaker, declarative_base, relationship, Session

# ---------- Config ----------
API_TOKEN = os.getenv("API_TOKEN", "supersecreto")  # cámbialo en prod
DB_URL = os.getenv("DB_URL", "sqlite:///./cicsa_mvp.db")
STATIC_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend"))

# ---------- DB ----------
engine = create_engine(
    DB_URL,
    connect_args={"check_same_thread": False} if DB_URL.startswith("sqlite") else {}
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base = declarative_base()

class Technician(Base):
    __tablename__ = "technicians"
    id = Column(Integer, primary_key=True, autoincrement=True)
    code = Column(String(64), unique=True, index=True)
    name = Column(String(128))
    events = relationship("Event", back_populates="technician")

class Event(Base):
    __tablename__ = "events"
    id = Column(Integer, primary_key=True, autoincrement=True)
    technician_id = Column(Integer, ForeignKey("technicians.id"), index=True)
    ticket_id = Column(String(64), index=True)
    status = Column(String(32))                 # en_ruta | en_sitio | finalizado
    lat = Column(Float)
    lon = Column(Float)
    accuracy_m = Column(Float, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    client_ts = Column(DateTime, nullable=True)
    notes = Column(Text, nullable=True)
    photo_path = Column(String(255), nullable=True)

    technician = relationship("Technician", back_populates="events")

Base.metadata.create_all(engine)

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def require_token(x_api_token: Optional[str] = Header(None)):
    if x_api_token != API_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Token")
    return True

# ---------- App ----------
app = FastAPI(title="CICSA Field MVP")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], allow_methods=["*"], allow_headers=["*"], allow_credentials=True
)

# ---------- Schemas ----------
class EventIn(BaseModel):
    technician_code: str
    ticket_id: str
    status: str
    lat: float
    lon: float
    accuracy_m: Optional[float] = None
    client_ts: Optional[datetime] = None
    notes: Optional[str] = None

class BulkEventsIn(BaseModel):
    events: List[EventIn]

class EventOut(BaseModel):
    id: int
    technician_code: str
    ticket_id: str
    status: str
    lat: float
    lon: float
    accuracy_m: Optional[float]
    created_at: datetime
    client_ts: Optional[datetime]
    notes: Optional[str]

# ---------- Helpers ----------
def get_or_create_technician(db: Session, code: str) -> Technician:
    t = db.query(Technician).filter_by(code=code).first()
    if not t:
        t = Technician(code=code, name=code)
        db.add(t)
        db.commit()
        db.refresh(t)
    return t

# ---------- API ----------
@app.get("/api/ping")
def ping():
    return {"ok": True, "time": datetime.utcnow().isoformat()}

@app.post("/api/events/bulk", dependencies=[Depends(require_token)])
def upload_events_bulk(payload: BulkEventsIn, db: Session = Depends(get_db)):
    inserted = 0
    for e in payload.events:
        tech = get_or_create_technician(db, e.technician_code)
        ev = Event(
            technician_id=tech.id,
            ticket_id=e.ticket_id,
            status=e.status,
            lat=e.lat, lon=e.lon,
            accuracy_m=e.accuracy_m,
            client_ts=e.client_ts,
            notes=e.notes
        )
        db.add(ev)
        inserted += 1
    db.commit()
    return {"ok": True, "inserted": inserted}

@app.get("/api/events", response_model=List[EventOut], dependencies=[Depends(require_token)])
def list_events(limit: int = 200, db: Session = Depends(get_db)):
    rows = (
        db.query(Event, Technician)
        .join(Technician, Event.technician_id == Technician.id)
        .order_by(Event.created_at.desc())
        .limit(limit)
        .all()
    )
    out = []
    for e, t in rows:
        out.append(EventOut(
            id=e.id, technician_code=t.code, ticket_id=e.ticket_id, status=e.status,
            lat=e.lat, lon=e.lon, accuracy_m=e.accuracy_m,
            created_at=e.created_at, client_ts=e.client_ts, notes=e.notes
        ))
    return out

# ---------- Static (AL FINAL) ----------
# Montar el frontend *después* de definir todos los /api para evitar 405 por StaticFiles
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
