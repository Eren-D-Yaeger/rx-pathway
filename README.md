# RxPathway

**Explainable Offline CYP450 & hERG Drug-Interaction Graph Checker** built for **CodeTheCure**.

## Why RxPathway?
Black-box LLM drug checkers routinely hallucinate fake drug interactions or miss mechanistic prodrug activation blocks (like Omeprazole blocking CYP2C19 activation of Clopidogrel). **RxPathway** runs a deterministic **C++17** drug-enzyme-target graph locally—tracing exact CYP2C9/CYP2C19/CYP3A4 inhibition chains and additive QT risks with FDA/CPIC citations and zero patient PHI.

## Architecture
- **C++17 Core (`core/rx_graph.cpp`)**: Mechanistic drug-enzyme-target graph (`4/4` deterministic assertions, 0 false positives on safe pairs).
- **Python FastAPI + SQLite WAL (`backend/app.py`)**: Local API (`/api/health`, `/api/check`) with honest out-of-formulary flagging.
- **TypeScript Clinical Prescription Pad UI (`web/` & `docs/`)**: Interactive SVG CYP450 pathway diagram and traceable evidence chain list with zero-backend GitHub Pages parity.

## Quick Verification
```bash
g++ -O3 -std=c++17 core/rx_graph.cpp -o core/rx_graph.exe
./core/rx_graph.exe --bench
python -m pytest -v
```

## Non-Diagnostic Notice
RxPathway is an educational and research pharmacology graph prototype using a synthetic formulary. It does not provide clinical diagnostic or prescribing advice and processes zero real PHI.
