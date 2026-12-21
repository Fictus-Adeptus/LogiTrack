#!/usr/bin/env sh
# Génère les PNG des diagrammes (PlantUML + Graphviz, Python/matplotlib)
# puis les copie dans latex/figuresChapitres.
set -eu
cd "$(dirname "$0")"
mkdir -p png
plantuml -tpng -Sdpi=150 -o png ./*.puml
"${PYTHON:-python3}" gantt_planning.py png/gantt_planning.png
cp png/*.png ../latex/figuresChapitres/
echo "Diagrammes générés dans diagrammes_conception/png et copiés dans latex/figuresChapitres"

# Tableau Kanban (HTML -> PNG via Chrome sans interface)
node capture_html.mjs "file://$PWD/kanban.html" "$PWD/png/kanban.png" 1300 1060 1500
rm -rf "$PWD/png/kanban.png.prof"
cp png/kanban.png ../latex/captures/kanban.png
