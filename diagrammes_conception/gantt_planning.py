import sys, datetime as dt
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.dates as mdates

# Planning prévisionnel : dates à ajuster au calendrier officiel du PFA.
phases = [
    ("Cadrage, cahier des charges, étude de l'existant", "2026-10-05", 14),
    ("Conception (UML, modèle de simulation, maquettes)", "2026-10-19", 14),
    ("Sprint 1 : monde simulé, API, tableau de bord", "2026-11-02", 14),
    ("Sprint 2 : modèles ML, export des arbres, parité", "2026-11-16", 14),
    ("Sprint 3 : expéditions, réacheminement, alertes", "2026-11-30", 14),
    ("Sprint 4 : Copilot IA, analyses, paramètres", "2026-12-14", 14),
    ("Tests, lanceur, documentation, rapport", "2026-12-28", 14),
]
fig, ax = plt.subplots(figsize=(10, 3.8), dpi=150)
for i, (name, start, days) in enumerate(phases):
    s = dt.date.fromisoformat(start)
    color = "#4A6FA5" if name.startswith("Sprint") else "#9FB4D6"
    ax.barh(i, days, left=mdates.date2num(s), height=0.55, color=color)
ax.set_yticks(range(len(phases)))
ax.set_yticklabels([p[0] for p in phases], fontsize=9)
ax.invert_yaxis()
ax.xaxis_date()
ax.xaxis.set_major_locator(mdates.WeekdayLocator(byweekday=mdates.MO, interval=1))
ax.xaxis.set_major_formatter(mdates.DateFormatter("%d/%m"))
plt.setp(ax.get_xticklabels(), fontsize=8, rotation=45)
ax.grid(axis="x", color="#dddddd", linewidth=0.6)
ax.set_axisbelow(True)
for side in ("top", "right"):
    ax.spines[side].set_visible(False)
ax.set_xlabel("Semaine (lundi)", fontsize=9)
plt.tight_layout()
plt.savefig(sys.argv[1])
