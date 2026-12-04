"use strict";
const FORMULARY = [
    { id: "warfarin", name: "Warfarin", cls: "Anticoagulant", substrates: ["CYP2C9"], prodrug_activators: [], inhibitors: [], narrow: true, qt: false },
    { id: "fluconazole", name: "Fluconazole", cls: "Azole", substrates: [], prodrug_activators: [], inhibitors: ["CYP2C9", "CYP2C19"], narrow: false, qt: true },
    { id: "simvastatin", name: "Simvastatin", cls: "Statin", substrates: ["CYP3A4"], prodrug_activators: [], inhibitors: [], narrow: true, qt: false },
    { id: "clarithromycin", name: "Clarithromycin", cls: "Macrolide", substrates: [], prodrug_activators: [], inhibitors: ["CYP3A4"], narrow: false, qt: true },
    { id: "clopidogrel", name: "Clopidogrel", cls: "Antiplatelet", substrates: [], prodrug_activators: ["CYP2C19"], inhibitors: [], narrow: true, qt: false },
    { id: "omeprazole", name: "Omeprazole", cls: "PPI", substrates: [], prodrug_activators: [], inhibitors: ["CYP2C19"], narrow: false, qt: false },
    { id: "amiodarone", name: "Amiodarone", cls: "Antiarrhythmic", substrates: [], prodrug_activators: [], inhibitors: ["CYP2C9", "CYP3A4"], narrow: true, qt: true },
    { id: "metformin", name: "Metformin", cls: "Biguanide", substrates: [], prodrug_activators: [], inhibitors: [], narrow: false, qt: false },
    { id: "acetaminophen", name: "Acetaminophen", cls: "Analgesic", substrates: [], prodrug_activators: [], inhibitors: [], narrow: false, qt: false },
];
let selectedIds = new Set(["warfarin", "fluconazole", "clopidogrel", "omeprazole"]);
function analyzeLocal(ids) {
    const known = FORMULARY.filter((d) => ids.includes(d.id));
    const chains = [];
    for (let i = 0; i < known.length; i++) {
        for (let j = i + 1; j < known.length; j++) {
            const a = known[i];
            const b = known[j];
            for (const [inh, sub] of [
                [a, b],
                [b, a],
            ]) {
                for (const enz of inh.inhibitors) {
                    if (sub.substrates.includes(enz)) {
                        chains.push({
                            severity: sub.narrow ? "MAJOR" : "MODERATE",
                            drug_a: inh.name,
                            drug_b: sub.name,
                            enzyme: enz,
                            mechanism: "CYP_INHIBITION_TOXICITY",
                            pathway: `${inh.name} --[inhibits]--> ${enz} <--[clears]-- ${sub.name}`,
                            evidence: `FDA Clinical DDI Table (${enz} inhibitor + narrow-index substrate)`,
                        });
                    }
                    if (sub.prodrug_activators.includes(enz)) {
                        chains.push({
                            severity: "MAJOR",
                            drug_a: inh.name,
                            drug_b: sub.name,
                            enzyme: enz,
                            mechanism: "PRODRUG_ACTIVATION_BLOCK",
                            pathway: `${inh.name} --[blocks]--> ${enz} --[activates]--> ${sub.name}`,
                            evidence: `CPIC Pharmacogenomics Guideline (${enz} prodrug activation)`,
                        });
                    }
                }
            }
            if (a.qt && b.qt) {
                chains.push({
                    severity: "MODERATE",
                    drug_a: a.name,
                    drug_b: b.name,
                    enzyme: "hERG K+",
                    mechanism: "ADDITIVE_QT_PROLONGATION",
                    pathway: `${a.name} --[hERG K+]--> QTc <--[hERG K+]-- ${b.name}`,
                    evidence: "CredibleMeds Additive QT Risk Class",
                });
            }
        }
    }
    const major = chains.filter((c) => c.severity === "MAJOR").length;
    const mod = chains.filter((c) => c.severity === "MODERATE").length;
    return {
        status: major > 0 ? "MAJOR_CONFLICT_DETECTED" : mod > 0 ? "MODERATE_CAUTION" : "NO_KNOWN_FORMULARY_CONFLICT",
        checked_drugs: known.map((d) => d.name),
        major_count: major,
        moderate_count: mod,
        chains,
    };
}
function renderSvg(res) {
    const svg = document.getElementById("rx-svg");
    if (!svg)
        return;
    const drugs = res.checked_drugs;
    const enzymes = Array.from(new Set(res.chains.map((c) => c.enzyme)));
    if (enzymes.length === 0) {
        svg.innerHTML = `
      <rect x="40" y="110" width="570" height="90" rx="12" fill="#ecfdf5" stroke="#047857" stroke-width="2" />
      <text x="325" y="150" text-anchor="middle" font-family="Source Serif 4" font-size="22" font-weight="700" fill="#047857">No Mechanistic CYP450 / QT Conflict Found</text>
      <text x="325" y="178" text-anchor="middle" font-family="JetBrains Mono" font-size="12" fill="#047857">Checked: ${drugs.join(" + ")} · 0 false positives</text>
    `;
        return;
    }
    const drugPos = new Map();
    const leftDrugs = drugs.slice(0, Math.ceil(drugs.length / 2));
    const rightDrugs = drugs.slice(Math.ceil(drugs.length / 2));
    leftDrugs.forEach((d, idx) => {
        const y = 65 + (idx * 200) / Math.max(1, leftDrugs.length - 1 || 1);
        drugPos.set(d, { x: 105, y: leftDrugs.length === 1 ? 160 : y });
    });
    rightDrugs.forEach((d, idx) => {
        const y = 65 + (idx * 200) / Math.max(1, rightDrugs.length - 1 || 1);
        drugPos.set(d, { x: 545, y: rightDrugs.length === 1 ? 160 : y });
    });
    const enzPos = new Map();
    enzymes.forEach((e, idx) => {
        const y = 75 + (idx * 170) / Math.max(1, enzymes.length - 1 || 1);
        enzPos.set(e, { x: 325, y: enzymes.length === 1 ? 160 : y });
    });
    let html = "";
    for (const c of res.chains) {
        const pA = drugPos.get(c.drug_a);
        const pB = drugPos.get(c.drug_b);
        const pE = enzPos.get(c.enzyme);
        if (!pA || !pB || !pE)
            continue;
        const col = c.severity === "MAJOR" ? "#b91c1c" : "#b45309";
        html += `<line x1="${pA.x}" y1="${pA.y}" x2="${pE.x}" y2="${pE.y}" stroke="${col}" stroke-width="3" />`;
        html += `<line x1="${pE.x}" y1="${pE.y}" x2="${pB.x}" y2="${pB.y}" stroke="${col}" stroke-width="3" stroke-dasharray="6,4" />`;
    }
    for (const [e, pos] of enzPos.entries()) {
        html += `
      <g>
        <rect x="${pos.x - 54}" y="${pos.y - 20}" width="108" height="40" rx="20" fill="#0e7490" stroke="#0f2942" stroke-width="2" />
        <text x="${pos.x}" y="${pos.y + 5}" text-anchor="middle" font-family="JetBrains Mono" font-size="13" font-weight="700" fill="#ffffff">${e}</text>
      </g>`;
    }
    for (const [d, pos] of drugPos.entries()) {
        html += `
      <g>
        <rect x="${pos.x - 78}" y="${pos.y - 20}" width="156" height="40" rx="8" fill="#ffffff" stroke="#0f2942" stroke-width="2" />
        <text x="${pos.x}" y="${pos.y + 5}" text-anchor="middle" font-family="Inter" font-size="13" font-weight="700" fill="#0f2942">${d}</text>
      </g>`;
    }
    svg.innerHTML = html;
}
function render(res) {
    const kMajor = document.getElementById("k-major");
    const kMod = document.getElementById("k-mod");
    const kStat = document.getElementById("k-status");
    const list = document.getElementById("chain-list");
    if (kMajor)
        kMajor.textContent = String(res.major_count);
    if (kMod)
        kMod.textContent = String(res.moderate_count);
    if (kStat) {
        kStat.textContent = res.major_count > 0 ? "MAJOR ALERT" : res.moderate_count > 0 ? "CAUTION" : "CLEAR";
        kStat.className = res.major_count > 0 ? "sk-val danger" : res.moderate_count > 0 ? "sk-val warn" : "sk-val";
    }
    renderSvg(res);
    if (list) {
        if (res.chains.length === 0) {
            list.innerHTML = `<div class="chain-card safe">✓ No known CYP450 or QT conflict among ${res.checked_drugs.join(", ")}.</div>`;
        }
        else {
            list.innerHTML = res.chains
                .map((c) => `
          <div class="chain-card ${c.severity === "MODERATE" ? "moderate" : ""}">
            <div class="chain-top">
              <span>${c.severity} · ${c.mechanism}</span>
              <span>${c.enzyme}</span>
            </div>
            <div class="chain-path">${c.pathway}</div>
            <div class="chain-ev">Source: ${c.evidence}</div>
          </div>`)
                .join("");
        }
    }
}
async function runCheck() {
    const ids = Array.from(selectedIds);
    try {
        const r = await fetch("/api/check", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ drugs: ids }),
        });
        if (!r.ok)
            throw new Error("offline");
        render((await r.json()));
    }
    catch {
        render(analyzeLocal(ids));
    }
}
function renderChips() {
    const wrap = document.getElementById("drug-chips");
    if (!wrap)
        return;
    wrap.innerHTML = FORMULARY.map((d) => `<button class="dchip ${selectedIds.has(d.id) ? "selected" : ""}" data-drug="${d.id}">${d.name} (${d.cls})</button>`).join("");
    wrap.querySelectorAll(".dchip").forEach((btn) => {
        btn.addEventListener("click", () => {
            const id = btn.dataset.drug;
            if (selectedIds.has(id))
                selectedIds.delete(id);
            else
                selectedIds.add(id);
            renderChips();
            void runCheck();
        });
    });
}
function setPreset(btnId, drugs) {
    selectedIds = new Set(drugs);
    document.querySelectorAll(".pbtn").forEach((b) => b.classList.remove("active"));
    document.getElementById(btnId)?.classList.add("active");
    renderChips();
    void runCheck();
}
document.getElementById("preset-highrisk")?.addEventListener("click", () => setPreset("preset-highrisk", ["warfarin", "fluconazole", "clopidogrel", "omeprazole"]));
document.getElementById("preset-prodrug")?.addEventListener("click", () => setPreset("preset-prodrug", ["clopidogrel", "omeprazole"]));
document.getElementById("preset-safe")?.addEventListener("click", () => setPreset("preset-safe", ["metformin", "acetaminophen"]));
renderChips();
void runCheck();
