# RC-banan

Isometriskt RC-bilspel för webbläsare och telefon. Ingen byggprocess, inga beroenden.

- Bana: Jonsered (ungefärlig layout tills riktig banskiss finns)
- Bil: XRAY XB2 med sju setupval (däck, motor, utväxling, dämpare fram/bak, diffolja, markfrigång)
- Väder som växlar enligt banans klimatprofil och påverkar greppet
- Time attack med sektortider och spökbil (sparas i `localStorage`)

## Köra

```
cd rc-game
python3 -m http.server 8000
```

Öppna `http://localhost:8000`. Fungerar även som statisk sajt (t.ex. GitHub Pages).

## Styrning

| | Gas/broms | Styrning | Övrigt |
|---|---|---|---|
| Tangentbord | ↑/↓ eller W/S | ←/→ eller A/D | R ställer tillbaka bilen, G garage |
| Touch | vänster tumme upp/ner | höger tumme vänster/höger | |
| Gamepad | RT/LT eller höger spak | vänster spak | Y tillbaka, Start garage |

## Struktur

- `js/track.js` – bangeometri, hopp, bandefinitioner
- `js/car.js` – setup, fysik, autopilot
- `js/weather.js` – väder
- `js/render.js` – isometrisk rendering
- `js/input.js`, `js/audio.js`, `js/game.js` – styrning, ljud, spelloop/HUD

Testparametrar: `?start=1&auto=1` (autopilot), `?weather=regn`.
