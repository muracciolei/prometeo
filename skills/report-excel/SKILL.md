---
name: report-excel
description: Creare file Excel professionali (report, tabelle, grafici) con openpyxl — usala per qualsiasi .xlsx che non sia banale.
---

# Report Excel professionali con openpyxl

Genera SEMPRE il file con uno script Python eseguito via `run_command`
(`python nome_script.py`), poi verifica con `list_dir` che il file esista.

## Regole di qualità

1. **Intestazioni**: prima riga in grassetto, sfondo scuro (`PatternFill`,
   es. `1F4E79`), testo bianco, `freeze_panes = "A2"` così restano visibili.
2. **Larghezza colonne**: calcolala dal contenuto
   (`max(len(str(cella))) + 2`), mai lasciare le colonne strette di default.
3. **Formati numerici**: valuta valuta (`'#,##0.00 "€"'`), percentuali
   (`'0.0%'`), date (`'DD/MM/YYYY'`) — mai numeri grezzi in un report.
4. **AutoFilter** sull'intervallo dei dati (`ws.auto_filter.ref = ws.dimensions`).
5. **Righe totali** in grassetto con formula vera (es. `=SUM(B2:B10)`), non
   valori precalcolati: il file deve restare vivo se l'utente lo modifica.
6. **Grafici** quando i dati lo meritano: `openpyxl.chart` (BarChart/LineChart/
   PieChart), con titolo e assi etichettati.
7. **Più fogli** se ci sono più argomenti: un foglio "Riepilogo" davanti.
8. Nomi di file e fogli in italiano, senza spazi strani (usa `_`).

## Scheletro di partenza

```python
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

wb = Workbook()
ws = wb.active
ws.title = "Riepilogo"

testa = Font(bold=True, color="FFFFFF")
fondo = PatternFill("solid", fgColor="1F4E79")

intestazioni = ["Voce", "Importo", "Data"]
ws.append(intestazioni)
for c in ws[1]:
    c.font, c.fill, c.alignment = testa, fondo, Alignment(horizontal="center")

# … righe dati con ws.append(...) …

for i, _ in enumerate(intestazioni, 1):
    col = get_column_letter(i)
    ws.column_dimensions[col].width = max(len(str(c.value or "")) for c in ws[col]) + 2

ws.freeze_panes = "A2"
ws.auto_filter.ref = ws.dimensions
wb.save("report.xlsx")
print("ok")
```

Alla fine dì all'utente il percorso completo del file creato.
