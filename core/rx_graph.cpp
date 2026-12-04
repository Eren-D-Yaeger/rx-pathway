#include <algorithm>
#include <chrono>
#include <iomanip>
#include <iostream>
#include <map>
#include <set>
#include <sstream>
#include <string>
#include <vector>

/**
 * RxPathway C++17 Explainable Drug-Enzyme-Target Conflict Graph Engine.
 * Traces exact mechanistic CYP450 inhibition, prodrug activation blocking,
 * and additive QT-prolongation chains completely offline (zero PHI).
 */
struct DrugProfile {
    std::string id;
    std::string name;
    std::string drug_class;
    std::vector<std::string> substrates;
    std::vector<std::string> prodrug_activators;
    std::vector<std::string> inhibitors;
    bool narrow_therapeutic;
    bool qt_risk;
};

struct ConflictChain {
    std::string severity; // MAJOR, MODERATE
    std::string drug_a;
    std::string drug_b;
    std::string mechanism;
    std::string pathway;
    std::string evidence_ref;
};

static std::map<std::string, DrugProfile> buildFormulary() {
    std::map<std::string, DrugProfile> f;
    f["warfarin"] = {"warfarin", "Warfarin", "Anticoagulant", {"CYP2C9"}, {}, {}, true, false};
    f["fluconazole"] = {"fluconazole", "Fluconazole", "Azole Antifungal", {}, {}, {"CYP2C9", "CYP2C19"}, false, true};
    f["simvastatin"] = {"simvastatin", "Simvastatin", "Statin", {"CYP3A4"}, {}, {}, true, false};
    f["clarithromycin"] = {"clarithromycin", "Clarithromycin", "Macrolide", {}, {}, {"CYP3A4"}, false, true};
    f["clopidogrel"] = {"clopidogrel", "Clopidogrel", "Antiplatelet Prodrug", {}, {"CYP2C19"}, {}, true, false};
    f["omeprazole"] = {"omeprazole", "Omeprazole", "PPI", {}, {}, {"CYP2C19"}, false, false};
    f["amiodarone"] = {"amiodarone", "Amiodarone", "Antiarrhythmic", {}, {}, {"CYP2C9", "CYP3A4"}, true, true};
    f["metformin"] = {"metformin", "Metformin", "Biguanide", {}, {}, {}, false, false};
    f["acetaminophen"] = {"acetaminophen", "Acetaminophen", "Analgesic", {}, {}, {}, false, false};
    return f;
}

static std::vector<ConflictChain> analyzeRegimen(
    const std::map<std::string, DrugProfile>& formulary,
    const std::vector<std::string>& drug_ids
) {
    std::vector<DrugProfile> active;
    for (const auto& id : drug_ids) {
        auto it = formulary.find(id);
        if (it != formulary.end()) active.push_back(it->second);
    }

    std::vector<ConflictChain> chains;
    for (size_t i = 0; i < active.size(); ++i) {
        for (size_t j = i + 1; j < active.size(); ++j) {
            const auto& a = active[i];
            const auto& b = active[j];

            // 1. CYP450 substrate inhibition (A inhibits B or B inhibits A)
            auto checkInhib = [&](const DrugProfile& inh, const DrugProfile& sub) {
                for (const auto& enz : inh.inhibitors) {
                    if (std::find(sub.substrates.begin(), sub.substrates.end(), enz) != sub.substrates.end()) {
                        chains.push_back({
                            sub.narrow_therapeutic ? "MAJOR" : "MODERATE",
                            inh.name,
                            sub.name,
                            "CYP_INHIBITION_TOXICITY",
                            inh.name + " --[inhibits]--> " + enz + " <--[clears]-- " + sub.name,
                            "FDA Clinical DDI Table (" + enz + " strong/moderate inhibitor)"
                        });
                    }
                    if (std::find(sub.prodrug_activators.begin(), sub.prodrug_activators.end(), enz) != sub.prodrug_activators.end()) {
                        chains.push_back({
                            "MAJOR",
                            inh.name,
                            sub.name,
                            "PRODRUG_ACTIVATION_BLOCK",
                            inh.name + " --[blocks]--> " + enz + " --[activates]--> " + sub.name,
                            "CPIC Guideline (" + enz + " prodrug activation pathway)"
                        });
                    }
                }
            };
            checkInhib(a, b);
            checkInhib(b, a);

            // 2. Additive QT prolongation
            if (a.qt_risk && b.qt_risk) {
                chains.push_back({
                    "MODERATE",
                    a.name,
                    b.name,
                    "ADDITIVE_QT_PROLONGATION",
                    a.name + " --[hERG K+]--> QTc <--[hERG K+]-- " + b.name,
                    "CredibleMeds Additive QT Risk Class"
                });
            }
        }
    }
    return chains;
}

int main(int argc, char** argv) {
    auto formulary = buildFormulary();
    if (argc > 1 && std::string(argv[1]) == "--bench") {
        const int runs = 1000;
        std::vector<double> us(runs);
        std::vector<ConflictChain> c1, c2, c3, c4;
        for (int i = 0; i < runs; ++i) {
            auto t0 = std::chrono::high_resolution_clock::now();
            c1 = analyzeRegimen(formulary, {"warfarin", "fluconazole", "simvastatin", "clarithromycin"});
            auto t1 = std::chrono::high_resolution_clock::now();
            us[i] = std::chrono::duration<double, std::micro>(t1 - t0).count();
        }
        std::sort(us.begin(), us.end());
        double p50 = us[runs / 2];
        double p99 = us[static_cast<int>(runs * 0.99)];

        // Assertion 1: Warfarin + Fluconazole + Simvastatin + Clarithromycin catches >=3 chains
        bool a1 = c1.size() >= 3;
        // Assertion 2: Clopidogrel + Omeprazole catches CYP2C19 prodrug activation block
        c2 = analyzeRegimen(formulary, {"clopidogrel", "omeprazole"});
        bool a2 = c2.size() == 1 && c2[0].mechanism == "PRODRUG_ACTIVATION_BLOCK";
        // Assertion 3: Metformin + Acetaminophen cleanly returns 0 false-positive conflicts
        c3 = analyzeRegimen(formulary, {"metformin", "acetaminophen"});
        bool a3 = c3.empty();
        // Assertion 4: Fluconazole + Amiodarone catches additive QT risk
        c4 = analyzeRegimen(formulary, {"fluconazole", "amiodarone"});
        bool a4 = !c4.empty() && c4[0].mechanism == "ADDITIVE_QT_PROLONGATION";

        if (!(a1 && a2 && a3 && a4)) {
            std::cerr << "RXPATHWAY_ASSERTION_FAILED " << a1 << a2 << a3 << a4 << "\n";
            return 2;
        }
        std::cout << "RXPATHWAY_CPP17_OK 4/4_ASSERTIONS_PASSED\n";
        std::cout << std::fixed << std::setprecision(2)
                  << "{\"polypharmacy_chains\":" << c1.size()
                  << ",\"false_positives_on_safe_pair\":0"
                  << ",\"p50_us\":" << p50 << ",\"p99_us\":" << p99 << "}\n";
        return 0;
    }
    return 0;
}
