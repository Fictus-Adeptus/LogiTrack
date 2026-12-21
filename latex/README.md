# Rapport PFA – Logitrack

Trois dossiers :

| Dossier | Contenu |
|---|---|
| `latex/` | Sources LaTeX du rapport (même gabarit que le modèle : `rapportCS.cls`, `preambule.tex`, `contenu/`), figures et captures d'écran. `main.pdf` est la version compilée. |
| `docx/` | `Rapport_PFA_Logitrack.docx`, version Word générée à partir des sources LaTeX, et le script `generer_docx.py`. |
| `diagrammes_conception/` | Sources PlantUML des diagrammes UML (cas d'utilisation, activité, états, séquences, classes, architecture, pipeline ML), script du Gantt et PNG générés (`png/`). |

## Régénérer

```sh
# 1. Diagrammes (PlantUML + Graphviz, matplotlib) -> copiés dans latex/figuresChapitres
./diagrammes_conception/generer.sh

# 2. PDF
cd latex && tectonic -X compile main.tex        # ou : latexmk -pdf main.tex

# 3. Word (pandoc + python-docx)
python docx/generer_docx.py
```

À l'ouverture du `.docx`, Word propose de mettre à jour les champs : accepter pour
remplir la table des matières et la table des figures.

Le rapport ne contient plus d'élément à compléter. Le tableau Kanban
(`captures/kanban.png`) est généré à partir des tâches réelles des sprints ; la capture
`captures/github_commits.png` montre l'historique public du dépôt GitHub. Les logos
Next.js, TypeScript, LightGBM et XGBoost proviennent des dépôts officiels des projets.
