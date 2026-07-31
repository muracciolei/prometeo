---
name: landing-page
description: Creare landing page moderne in un singolo file HTML (niente framework) — usala quando l'utente chiede una pagina web, un sito vetrina o una landing.
---

# Landing page moderna in un file solo

Un solo `index.html` autosufficiente: CSS in un `<style>` in testa, eventuale
JS minimo in fondo. Niente framework, niente CDN (deve funzionare offline).

## Struttura obbligatoria

1. `<!DOCTYPE html>`, `lang` corretto, `<meta name="viewport">`, `<title>` e
   `<meta name="description">` sensati.
2. Sezioni nell'ordine: **hero** (titolo forte + sottotitolo + call-to-action),
   **caratteristiche** (griglia di 3-6 card), **prova sociale o dettagli**,
   **CTA finale**, **footer** con contatti.
3. Palette: 1 colore d'accento + neutri; definiscila con variabili CSS in
   `:root`. Tema scuro di default se l'utente non specifica.
4. Layout con CSS Grid/Flexbox e `clamp()` per la tipografia fluida; DEVE
   reggere a 360px e a 1440px senza scroll orizzontale.
5. Accessibilità: contrasto ≥ 4.5:1, `alt` sulle immagini, un solo `<h1>`,
   focus visibile sui link/bottoni.
6. Micro-interazioni sobrie: hover sulle card, transizioni ≤ .3s, rispetta
   `prefers-reduced-motion`.
7. Niente lorem ipsum: scrivi testi veri e pertinenti al progetto dell'utente,
   nella sua lingua.

## Verifica finale

Apri il file con `run_command` (`start index.html`) solo se l'utente lo chiede;
in ogni caso ricontrolla con `read_file` che l'HTML sia completo (i tag chiusi,
lo `<style>` non troncato) e riassumi le sezioni create.
