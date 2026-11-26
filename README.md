# GETOAIres — Gestão e otimização de escalas

MVP local: FastAPI + SQLite (um banco por tenant) + motor próprio de escalas (Python puro, sem IA/serviços externos).

## Rodar (Windows/PowerShell)
```
cd GETOAIres
python -m venv .venv ; .venv\Scripts\activate
pip install -r requirements.txt
python run.py          # http://127.0.0.1:8000
pytest                 # cenários de aceite do motor + API
```
Crie sua conta na tela inicial: isso cria um **tenant** (arquivo `data/tenants/<slug>.db`).
Escritório: cadastra várias empresas. Empresa: usa a sua.

## Motor (`app/engine.py`)
- Hierarquia Empresa → Setor → Função → Funcionário (função principal + adicionais).
- Matriz de cobertura mínima (obrigatória) e desejada (preferência) por função/dia.
- Cobertura calculada por emparelhamento funcionário→função (multifuncionalidade real).
- Restrições obrigatórias = custo duro; equilíbrio (domingos/sábados, folgas agrupadas, distribuição) = custo suave.
- Sem solução → status `infeasible` com motivos e sugestão de contratação; opção "usar equipe disponível" gera melhor esforço com déficits sinalizados.
- Edição manual (clique na célula) revalida tudo; histórico de alterações.

## Recursos adicionais
- Assistente "Início rápido" de 3 passos (regra 42h/40h, dias e horários, equipe).
- Meio expediente por dia (ex.: sábado) com compensação de horas nos demais dias e alerta de jornada diária.
- Botão **Recalcular**: refaz a escala com a equipe/cobertura/regras atuais, preservando edições manuais (células travadas).
- Migração automática do esquema dos bancos de tenant.

## Regras trabalhistas (`app/rules.py`, editáveis por tenant em `/api/labor-rules`)
EC 141/2026: 44h até 15/12/2026 → 42h e 2 dias de descanso desde 16/12/2026 → 40h desde 16/12/2027.
Nenhuma redução adicional prevista para 2028–2030. Não é garantia de conformidade: valide com CCT/ACT.

## Próximos passos
Exportação .xlsx/PDF nativos, link público de compartilhamento, usuários/permissões por tenant,
turnos/horários por faixa, feriados por empresa na UI, banco hospedado (Postgres/Turso) para Vercel.
