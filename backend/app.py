from __future__ import annotations

import json
import sqlite3
import subprocess
import time
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent.parent
CORE_EXE = ROOT / "core" / "rx_graph.exe"
WEB_DIR = ROOT / "web"
DB_PATH = ROOT / "data" / "rx_checks.sqlite3"
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="RxPathway Explainable DDI Graph", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def init_db() -> None:
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS regimen_checks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at REAL NOT NULL,
                drugs_json TEXT NOT NULL,
                major_count INTEGER NOT NULL,
                moderate_count INTEGER NOT NULL
            )
            """
        )


init_db()

FORMULARY: dict[str, dict[str, Any]] = {
    "warfarin": {"id": "warfarin", "name": "Warfarin", "class": "Anticoagulant", "substrates": ["CYP2C9"], "prodrug_activators": [], "inhibitors": [], "narrow": True, "qt": False},
    "fluconazole": {"id": "fluconazole", "name": "Fluconazole", "class": "Azole Antifungal", "substrates": [], "prodrug_activators": [], "inhibitors": ["CYP2C9", "CYP2C19"], "narrow": False, "qt": True},
    "simvastatin": {"id": "simvastatin", "name": "Simvastatin", "class": "Statin", "substrates": ["CYP3A4"], "prodrug_activators": [], "inhibitors": [], "narrow": True, "qt": False},
    "clarithromycin": {"id": "clarithromycin", "name": "Clarithromycin", "class": "Macrolide", "substrates": [], "prodrug_activators": [], "inhibitors": ["CYP3A4"], "narrow": False, "qt": True},
    "clopidogrel": {"id": "clopidogrel", "name": "Clopidogrel", "class": "Antiplatelet Prodrug", "substrates": [], "prodrug_activators": ["CYP2C19"], "inhibitors": [], "narrow": True, "qt": False},
    "omeprazole": {"id": "omeprazole", "name": "Omeprazole", "class": "PPI", "substrates": [], "prodrug_activators": [], "inhibitors": ["CYP2C19"], "narrow": False, "qt": False},
    "amiodarone": {"id": "amiodarone", "name": "Amiodarone", "class": "Antiarrhythmic", "substrates": [], "prodrug_activators": [], "inhibitors": ["CYP2C9", "CYP3A4"], "narrow": True, "qt": True},
    "metformin": {"id": "metformin", "name": "Metformin", "class": "Biguanide", "substrates": [], "prodrug_activators": [], "inhibitors": [], "narrow": False, "qt": False},
    "acetaminophen": {"id": "acetaminophen", "name": "Acetaminophen", "class": "Analgesic", "substrates": [], "prodrug_activators": [], "inhibitors": [], "narrow": False, "qt": False},
}


class CheckRequest(BaseModel):
    drugs: list[str] = Field(default_factory=lambda: ["warfarin", "fluconazole", "clopidogrel", "omeprazole"])


def analyze_regimen(drug_ids: list[str]) -> dict[str, Any]:
    known = [FORMULARY[d.lower()] for d in drug_ids if d.lower() in FORMULARY]
    unknown = [d for d in drug_ids if d.lower() not in FORMULARY]
    chains: list[dict[str, Any]] = []

    for i in range(len(known)):
        for j in range(i + 1, len(known)):
            a, b = known[i], known[j]
            for inh, sub in ((a, b), (b, a)):
                for enz in inh["inhibitors"]:
                    if enz in sub["substrates"]:
                        chains.append(
                            {
                                "severity": "MAJOR" if sub["narrow"] else "MODERATE",
                                "drug_a": inh["name"],
                                "drug_b": sub["name"],
                                "enzyme": enz,
                                "mechanism": "CYP_INHIBITION_TOXICITY",
                                "pathway": f"{inh['name']} --[inhibits]--> {enz} <--[clears]-- {sub['name']}",
                                "evidence": f"FDA Clinical DDI Table ({enz} inhibitor + narrow-index substrate)",
                            }
                        )
                    if enz in sub["prodrug_activators"]:
                        chains.append(
                            {
                                "severity": "MAJOR",
                                "drug_a": inh["name"],
                                "drug_b": sub["name"],
                                "enzyme": enz,
                                "mechanism": "PRODRUG_ACTIVATION_BLOCK",
                                "pathway": f"{inh['name']} --[blocks]--> {enz} --[activates]--> {sub['name']}",
                                "evidence": f"CPIC Pharmacogenomics Guideline ({enz} prodrug activation)",
                            }
                        )
            if a["qt"] and b["qt"]:
                chains.append(
                    {
                        "severity": "MODERATE",
                        "drug_a": a["name"],
                        "drug_b": b["name"],
                        "enzyme": "hERG K+",
                        "mechanism": "ADDITIVE_QT_PROLONGATION",
                        "pathway": f"{a['name']} --[hERG K+]--> QTc <--[hERG K+]-- {b['name']}",
                        "evidence": "CredibleMeds Additive QT Risk Class",
                    }
                )

    major = sum(1 for c in chains if c["severity"] == "MAJOR")
    moderate = sum(1 for c in chains if c["severity"] == "MODERATE")
    status = "MAJOR_CONFLICT_DETECTED" if major > 0 else ("MODERATE_CAUTION" if moderate > 0 else "NO_KNOWN_FORMULARY_CONFLICT")
    return {
        "status": status,
        "checked_drugs": [d["name"] for d in known],
        "unknown_drugs": unknown,
        "major_count": major,
        "moderate_count": moderate,
        "chains": chains,
        "disclaimer": "Educational & research pharmacology graph only — NOT clinical diagnostic or prescribing advice. Zero real PHI.",
    }


def probe_cpp() -> dict[str, Any]:
    if not CORE_EXE.exists():
        return {"available": False}
    try:
        proc = subprocess.run([str(CORE_EXE), "--bench"], capture_output=True, text=True, timeout=5, check=True)
        lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
        return {"available": True, "banner": lines[0], "metrics": json.loads(lines[-1])}
    except Exception as exc:
        return {"available": False, "error": str(exc)}


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "service": "RxPathway", "offline_mode": True, "cpp17_core": probe_cpp()}


@app.post("/api/check")
def check(req: CheckRequest) -> dict[str, Any]:
    res = analyze_regimen(req.drugs)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            "INSERT INTO regimen_checks (created_at, drugs_json, major_count, moderate_count) VALUES (?, ?, ?, ?)",
            (time.time(), json.dumps(req.drugs), res["major_count"], res["moderate_count"]),
        )
    return res


if (WEB_DIR / "dist").exists():
    app.mount("/dist", StaticFiles(directory=str(WEB_DIR / "dist")), name="dist")


@app.get("/styles.css")
def styles_css() -> FileResponse:
    return FileResponse(WEB_DIR / "styles.css")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(WEB_DIR / "index.html")
