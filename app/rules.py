"""Motor de regras trabalhistas (separado do motor de cobertura).

Tabela de vigência editável por tenant (settings.labor_rules), sem mexer no código.

Fonte da tabela padrão: Emenda Constitucional 141/2026 (PEC 221/2019), publicada em 16/10/2026:
  - até 15/12/2026: 44h semanais, 1 descanso semanal (divisor 220)
  - de 16/12/2026: 42h semanais, 2 dias de descanso (divisor 210)
  - de 16/12/2027 (14 meses após a publicação): 40h semanais (divisor 200)
Não há redução adicional prevista para 2028–2030 na EC 141; se surgir norma nova, basta
incluir uma linha na tabela. VALIDE com o escritório (CCTs/ACTs podem alterar regras).
"""
from __future__ import annotations
from datetime import date

DEFAULT_LABOR_RULES = {
    "version": "EC141-2026",
    "disclaimer": "Parâmetros configuráveis. Não representam garantia de conformidade legal; "
                  "valide com convenções/acordos coletivos aplicáveis.",
    "max_daily_hours": 8.0,
    "max_daily_hours_with_agreement": 10.0,  # compensação/CCT (transição permite ampliar a jornada diária)
    "min_interjornada_hours": 11.0,
    "max_consecutive_days": 6,
    "periods": [
        {"from": "1988-10-05", "weekly_max": 44.0, "rest_days": 1},
        {"from": "2026-12-16", "weekly_max": 42.0, "rest_days": 2},
        {"from": "2027-12-16", "weekly_max": 40.0, "rest_days": 2},
    ],
}

MODELS = {"5x2": 5, "6x1": 6, "4x3": 4}


def period_for(d: date, rules: dict) -> dict:
    cur = rules["periods"][0]
    for p in sorted(rules["periods"], key=lambda x: x["from"]):
        if date.fromisoformat(p["from"]) <= d:
            cur = p
    return cur


def weekly_limit(d: date, rules: dict) -> float:
    return float(period_for(d, rules)["weekly_max"])


def rest_days_required(d: date, rules: dict) -> int:
    return int(period_for(d, rules)["rest_days"])


def work_days_for_model(model: str) -> int:
    return MODELS.get(model, 5)
