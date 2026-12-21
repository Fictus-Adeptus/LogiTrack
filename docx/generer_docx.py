r"""Génère docx/Rapport_PFA_Logitrack.docx à partir des sources LaTeX (latex/).

Étapes :
  1. compile le LaTeX avec tectonic (dans un dossier temporaire) pour récupérer
     les numéros de figures, tableaux et sections (main.aux) et l'ordre de la
     bibliographie (main.bbl) ;
  2. aplatit main.tex et remplace les macros du gabarit (\capture, \logotechno,
     \aremplir, ...) par du LaTeX standard que pandoc comprend ;
  3. convertit avec pandoc ;
  4. met en forme le .docx (page de garde, marges, en-tête, pied de page,
     bordures des tableaux, texte « à compléter » en rouge).

Usage (depuis la racine du dépôt) :
  python docx/generer_docx.py
Dépendances : tectonic, pandoc, python-docx.
"""
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]
LATEX = ROOT / "latex"
OUT = ROOT / "docx" / "Rapport_PFA_Logitrack.docx"
FONT = "Times New Roman"
BLUE = RGBColor(0x1F, 0x3A, 0x5F)


# ---------------------------------------------------------------- 1. LaTeX
def compile_latex(tmp: Path):
    subprocess.run(["tectonic", "-X", "compile", "--keep-intermediates", "--outdir", str(tmp),
                    str(LATEX / "main.tex")], cwd=LATEX, check=True, capture_output=True)
    labels = {}
    for line in (tmp / "main.aux").read_text(encoding="utf-8").splitlines():
        m = re.match(r"\\newlabel\{([^}]*)\}\{\{([^}]*)\}", line)
        if m and not m.group(1).endswith("@cref"):
            labels[m.group(1)] = m.group(2)
    bbl = (tmp / "main.bbl").read_text(encoding="utf-8")
    return labels, bbl


def braced(text: str, start: int):
    """Return (content, end) of the {...} group starting at text[start] == '{'."""
    depth = 0
    for i in range(start, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return text[start + 1:i], i + 1
    raise ValueError("unbalanced braces")


def replace_macro(text: str, name: str, nargs: int, render):
    out, pos = [], 0
    pattern = re.compile(r"\\" + name + r"(?![A-Za-z])")
    while True:
        m = pattern.search(text, pos)
        if not m:
            out.append(text[pos:])
            return "".join(out)
        out.append(text[pos:m.start()])
        i, args = m.end(), []
        for _ in range(nargs):
            while text[i] in " \n":
                i += 1
            arg, i = braced(text, i)
            args.append(arg)
        out.append(render(*args))
        pos = i


def flatten(path: Path) -> str:
    text = path.read_text(encoding="utf-8")
    return re.sub(r"\\input\{([^}]*)\}",
                  lambda m: flatten(LATEX / (m.group(1) if m.group(1).endswith(".tex") else m.group(1) + ".tex")),
                  text)


def figure(path, caption, label, labels, width=r"\textwidth"):
    number = labels.get(label, "")
    return (f"\\begin{{figure}}\n\\centering\n\\includegraphics[width={width}]{{{path}}}\n"
            f"\\caption{{Figure {number} -- {caption}}}\n\\end{{figure}}\n")


def prepare(labels, bbl) -> str:
    body = flatten(LATEX / "main.tex")
    body = body[body.index(r"\begin{document}") + len(r"\begin{document}"):body.index(r"\end{document}")]
    # page de garde : construite séparément ; macros de mise en page LaTeX
    body = re.sub(r"%[^\n]*", "", body.replace(r"\%", "PERCENTSIGN"))
    body = re.sub(r"\\makeatletter.*?\\makeatother", "", body, flags=re.S)
    start = body.index(r"\titre{")
    body = body[:start] + body[body.index(r"\fairepagedegarde") + len(r"\fairepagedegarde"):]
    for cmd in [r"\tabledematieres", r"\listoffigures", r"\clearpage", r"\nocite{*}", r"\FloatBarrier",
                r"\bibliographystyle{ieeetr}", r"\bibliography{bibliography}", r"\medskip", r"\noindent"]:
        body = body.replace(cmd, "")
    body = re.sub(r"\\(markboth|addcontentsline)\{[^}]*\}\{[^}]*\}(\{[^}]*\})?", "", body)
    body = re.sub(r"\\setcounter\{section\}\{0\}", "", body)
    body = re.sub(r"\\vspace\{[^}]*\}", "", body)
    body = re.sub(r"\\renewcommand\{\\arraystretch\}\{[^}]*\}", "", body)

    # macros du gabarit
    body = replace_macro(body, "aremplir", 1, lambda t: f"\\textbf{{[À compléter : {t}]}}")
    body = replace_macro(body, "textcolor", 2, lambda c, t: f"\\textbf{{{t}}}" if c == "red" else t)
    body = replace_macro(body, "capture", 3, lambda f, c, l: figure(f"captures/{f}", c, l, labels))
    body = replace_macro(body, "captureareserver", 3,
                         lambda h, c, l: f"\n\n\\textbf{{[Capture d'écran à insérer : Figure {labels.get(l, '')} -- {c}]}}\n\n")

    def logo(f, w, c, l):
        if (LATEX / "logos" / f).exists():
            return figure(f"logos/{f}", c, l, labels, w)
        return f"\n\n\\textbf{{[Logo à ajouter : logos/{f} -- Figure {labels.get(l, '')} -- {c}]}}\n\n"
    body = replace_macro(body, "logotechno", 4, logo)
    body = re.sub(r"\\makecell\[[a-z]*\]", r"\\makecell", body)
    body = replace_macro(body, "makecell", 1, lambda t: t.replace(r"\\", " "))
    body = replace_macro(body, "fbox", 1, lambda t: t)
    body = replace_macro(body, "parbox", 2, lambda w, t: "\\begin{quote}\n" + t.replace(r"\centering", "") + "\n\\end{quote}")
    body = re.sub(r"\\begin\{tabular\}\{@\{\}>\{\\raggedright\\arraybackslash\}p\{3cm\} >\{\\raggedright\\arraybackslash\}p\{11cm\}@\{\}\}",
                  r"\\begin{tabular}{|p{3cm}|p{11cm}|}", body)
    body = body.replace(r"\og ", "« ").replace(r"\og{}", "« ").replace(r"\fg{}", " »").replace(r"\fg", " »")
    body = body.replace(r"\oe{}", "œ")

    # légendes de figures et de tableaux numérotées comme dans le PDF
    def numbered_float(m):
        env, content = m.group(1), m.group(2)
        label = re.search(r"\\label\{([^}]*)\}", content)
        number = labels.get(label.group(1), "") if label else ""
        name = "Figure" if env == "figure" else "Tableau"
        content = re.sub(r"\\caption\{(?!Figure )", lambda _: f"\\caption{{{name} {number} -- ", content)
        content = re.sub(r"\\includegraphics\[([^\]]*)\]",
                         lambda g: g.group(0) if re.search(r"width=0\.[0-4]", g.group(1)) else r"\includegraphics[width=\textwidth]",
                         content)
        return f"\\begin{{{env}}}{content}\\end{{{env}}}"
    body = re.sub(r"\\begin\{(figure|table)\}(?:\[[^\]]*\])?(.*?)\\end\{\1\}", numbered_float, body, flags=re.S)
    body = re.sub(r"\\label\{[^}]*\}", "", body)
    body = re.sub(r"\\(?:ref|pageref)\{([^}]*)\}", lambda m: labels.get(m.group(1), "?"), body)

    # titres numérotés comme dans la classe report (sections remises à 1 à chaque chapitre)
    out, chapter, section, subsection = [], 0, 0, 0
    for line in body.split("\n"):
        m = re.match(r"\s*\\(chapter|section|subsection|subsubsection)(\*?)\{(.*)\}\s*$", line)
        if m:
            kind, star, title = m.groups()
            if kind == "chapter":
                section = 0
                if not star:
                    chapter += 1
                    title = f"Chapitre {chapter} : {title}"
            elif kind == "section" and not star:
                section += 1
                subsection = 0
                title = f"{section}  {title}"
            elif kind == "subsection" and not star:
                subsection += 1
                title = f"{section}.{subsection}  {title}"
            line = f"\\{kind}*{{{title}}}"
        out.append(line)
    body = "\n".join(out)

    # bibliographie IEEE : numéros dans l'ordre de main.bbl
    keys = re.findall(r"\\bibitem\{([^}]*)\}", bbl)
    numbers = {key: i + 1 for i, key in enumerate(keys)}
    body = re.sub(r"~?\\cite\{([^}]*)\}",
                  lambda m: " [" + ", ".join(str(numbers[k.strip()]) for k in m.group(1).split(",")) + "]", body)
    items = re.split(r"\\bibitem\{[^}]*\}", bbl.split(r"\end{thebibliography}")[0])[1:]
    entries = []
    for n, item in enumerate(items, 1):
        item = re.sub(r"\\newblock\s*", "", item).strip()
        item = re.sub(r"\\url\{([^}]*)\}", r"\\texttt{\1}", item)
        entries.append(f"[{n}] {item}\n")
    body += "\n\\chapter*{Bibliographie}\n\n" + "\n".join(entries)
    return body.replace("PERCENTSIGN", r"\%")


# ---------------------------------------------------------------- 2. pandoc
def reference_docx(path: Path):
    path.write_bytes(subprocess.run(["pandoc", "--print-default-data-file", "reference.docx"],
                                    check=True, capture_output=True).stdout)
    doc = Document(path)
    styles = doc.styles
    for name in ["Normal", "Body Text", "First Paragraph", "Compact", "Block Text"]:
        if name in [s.name for s in styles]:
            s = styles[name]
            s.font.name, s.font.size = FONT, Pt(12)
            s.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
            s.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
            s.paragraph_format.space_after = Pt(6)
            s.paragraph_format.line_spacing = 1.15
    for level, size in [(1, 24), (2, 16), (3, 13), (4, 12), (5, 12)]:
        s = styles[f"Heading {level}"]
        s.font.name, s.font.size, s.font.bold = FONT, Pt(size), True
        s.font.color.rgb = RGBColor(0, 0, 0) if level > 1 else BLUE
        s.element.rPr.rFonts.set(qn("w:asciiTheme"), "") if False else None
        rfonts = s.element.rPr.rFonts
        for attr in ["w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"]:
            rfonts.attrib.pop(qn(attr), None)
        rfonts.set(qn("w:ascii"), FONT)
        rfonts.set(qn("w:hAnsi"), FONT)
        s.paragraph_format.space_before = Pt(36 if level == 1 else 14)
        s.paragraph_format.space_after = Pt(18 if level == 1 else 6)
        s.paragraph_format.keep_with_next = True
        s.paragraph_format.page_break_before = level == 1
    for name in ["Image Caption", "Table Caption"]:
        s = styles[name]
        s.font.name, s.font.size, s.font.italic = FONT, Pt(10.5), False
        s.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    if "Captioned Figure" in [s.name for s in styles]:
        styles["Captioned Figure"].paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    if "Figure" in [s.name for s in styles]:
        styles["Figure"].paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    s = styles["Block Text"]
    s.font.italic = True
    s.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.save(path)


def run_pandoc(tex: Path, ref: Path, out: Path):
    subprocess.run(["pandoc", str(tex), "-f", "latex", "-o", str(out), "--reference-doc", str(ref),
                    "--resource-path", str(LATEX), "--toc", "--toc-depth=3", "--lof",
                    "-M", "lang=fr-FR", "-M", "toc-title=Table des matières", "-M", "lof-title=Table des figures"],
                   check=True, cwd=LATEX)


# ---------------------------------------------------------------- 3. mise en forme
def field(paragraph, instruction):
    run = paragraph.add_run()
    for kind, text in [("begin", None), (None, instruction), ("separate", None), ("end", None)]:
        if kind:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
        else:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = text
        run._r.append(el)


def border(paragraph, side="bottom"):
    p_pr = paragraph._p.get_or_add_pPr()
    borders = OxmlElement("w:pBdr")
    line = OxmlElement(f"w:{side}")
    for k, v in {"w:val": "single", "w:sz": "6", "w:space": "4", "w:color": "000000"}.items():
        line.set(qn(k), v)
    borders.append(line)
    p_pr.append(borders)


def read_cover():
    text = (LATEX / "contenu" / "pageDeGarde.tex").read_text(encoding="utf-8")
    def arg(name):
        start = text.index("\\" + name + "{") + len(name) + 1
        value = braced(text, start)[0]
        value = replace_macro(value, "textcolor", 2, lambda c, t: t)
        value = replace_macro(value, "textsuperscript", 1, lambda t: t)
        return [re.sub(r"\s+", " ", part).strip() for part in value.split(r"\\") if part.strip()]
    return {k: arg(k) for k in ["titre", "mention", "filiere", "eleve", "dates"]}


def cover(doc: Document):
    info = read_cover()
    anchor = doc.element.body[0]
    first = doc.add_paragraph()
    anchor.addprevious(first._p)
    def para(text="", size=12, bold=False, smallcaps=False, italic=False, color=None, after=6):
        p = first.insert_paragraph_before()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(after)
        if text:
            r = p.add_run(text)
            r.font.name, r.font.size, r.bold, r.italic, r.font.small_caps = FONT, Pt(size), bold, italic, smallcaps
            if color:
                r.font.color.rgb = color
        return p
    p = first.insert_paragraph_before()
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.add_run().add_picture(str(LATEX / "logos" / "coin_haut.png"), width=Cm(2.6))
    p = para(after=12)
    p.add_run().add_picture(str(LATEX / "logos" / "emsi.png"), width=Cm(5))
    border(para(after=8))
    for line in info["titre"]:
        para(line, size=18, bold=True, after=2)
    border(para(after=20))
    red = RGBColor(0xC0, 0, 0)
    for name in info["eleve"]:
        para(name, size=15, smallcaps=True, color=red if name.startswith("[") else None, after=2)
    para(after=8)
    for line in info["mention"] + info["filiere"]:
        para(line, size=12, smallcaps=True, after=2)
    para(after=12)
    para(info["dates"][0], size=13, after=20)
    first._p.getparent().remove(first._p)


def finish(path: Path):
    doc = Document(path)
    # mise en page A4, marges 3 cm, en-tête (logo) et numéro de page
    for section in doc.sections:
        section.page_width, section.page_height = Cm(21), Cm(29.7)
        for side in ["left_margin", "right_margin", "top_margin", "bottom_margin"]:
            setattr(section, side, Cm(3))
        section.different_first_page_header_footer = True
        header = section.header.paragraphs[0]
        header.add_run().add_picture(str(LATEX / "logos" / "emsi.png"), height=Cm(0.9))
        r = header.add_run("\tRapport de Projet de Fin d'Année -- Logitrack")
        r.font.size, r.font.name, r.italic = Pt(9), FONT, True
        header.paragraph_format.tab_stops.add_tab_stop(Cm(15), alignment=2)
        border(header)
        footer = section.footer.paragraphs[0]
        footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        field(footer, "PAGE")
    # tableaux : bordures et police
    for table in doc.tables[0:]:
        tbl_pr = table._tbl.tblPr
        borders = OxmlElement("w:tblBorders")
        for side in ["top", "left", "bottom", "right", "insideH", "insideV"]:
            el = OxmlElement(f"w:{side}")
            for k, v in {"w:val": "single", "w:sz": "4", "w:space": "0", "w:color": "808080"}.items():
                el.set(qn(k), v)
            borders.append(el)
        tbl_pr.append(borders)
        table.alignment = WD_TABLE_ALIGNMENT.CENTER
        for row in table.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
                    for r in p.runs:
                        r.font.size = Pt(10.5)
    # éléments à compléter en rouge
    for p in doc.paragraphs + [p for t in doc.tables for row in t.rows for c in row.cells for p in c.paragraphs]:
        for r in p.runs:
            if r.text.startswith("[") and ("À compléter" in r.text or "à insérer" in r.text or "à ajouter" in r.text
                                           or "Membre" in r.text or "Nom de" in r.text):
                r.font.color.rgb = RGBColor(0xC0, 0, 0)
    # images : largeur maximale de la zone de texte
    max_width, max_height = Cm(15), Cm(19)
    for shape in doc.inline_shapes:
        if shape.width > max_width:
            ratio = max_width / shape.width
            shape.width, shape.height = max_width, int(shape.height * ratio)
        if shape.height > max_height:
            ratio = max_height / shape.height
            shape.width, shape.height = int(shape.width * ratio), max_height
    # sauts de page des titres non voulus en tête de document (après la page de garde)
    cover(doc)
    # table des matières et des figures après l'abstract, comme dans le gabarit LaTeX
    body = doc.element.body
    sdts = [el for el in body if el.tag == qn("w:sdt")]
    target = next(p._p for p in doc.paragraphs
                  if p.style.name == "Heading 1" and p.text.startswith("Liste des abréviations"))
    for i, sdt in enumerate(sdts):
        target.addprevious(sdt)
        if i == 0:
            brk = OxmlElement("w:p")
            r = OxmlElement("w:r")
            b = OxmlElement("w:br")
            b.set(qn("w:type"), "page")
            r.append(b)
            brk.append(r)
            sdts[0].addprevious(brk)
    # demander à Word de mettre à jour la table des matières à l'ouverture
    settings = doc.settings.element
    update = OxmlElement("w:updateFields")
    update.set(qn("w:val"), "true")
    settings.append(update)
    doc.save(path)


def main():
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        labels, bbl = compile_latex(tmp)
        tex = tmp / "rapport_pandoc.tex"
        tex.write_text("\\documentclass{report}\n\\usepackage{graphicx}\n\\begin{document}\n"
                       + prepare(labels, bbl) + "\n\\end{document}\n", encoding="utf-8")
        if "--debug" in sys.argv:
            (ROOT / "docx" / "rapport_pandoc.tex").write_text(tex.read_text(encoding="utf-8"), encoding="utf-8")
        ref = tmp / "reference.docx"
        reference_docx(ref)
        run_pandoc(tex, ref, OUT)
    finish(OUT)
    print(f"Écrit : {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
