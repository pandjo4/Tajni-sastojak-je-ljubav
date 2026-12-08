# Chef's Market

Multiplayer kuharska igra za 2–3 igrača (HTML, CSS, vanilla JS, Node.js, Express, Socket.IO).

## Šta je novo u v2
- **Tajne gajbe:** svaka runda prikazuje 6 otkrivenih namirnica i 4 skrivene. Skrivene su uvijek 2 najvrjednije i 2 najjeftinije od 10 izvučenih. Server šalje klijentu samo neprozirne ID-ove, pa se tip i vrijednost ne mogu iščitati prije otvaranja. Igrač vidi raspon ("vrijede ≥ X" / "≤ Y"), ali ne zna koja je koja.
- Potpuno novi izgled (noćna pijaca), animacije otvaranja gajbe, postavljanja namirnica i završetka recepta.
- Protivnici: vide se njihovi recepti i napredak (koje sastojke su pokrili), bez konkretnih vrijednosti do kraja partije.
- Reconnect: sesija se čuva u pregledniku i automatski vraća (`resume`), i nakon osvježavanja stranice.
- Igrač koji izgubi vezu: server bira umjesto njega nakon 12 s; nakon 90 s se smatra da je napustio partiju. Host se automatski prebacuje.
- Tajmer od 30 s sinkronizira se sa serverskim satom (`deadlineAt` + `serverNow`), pa ostaje tačan i nakon reconnecta.
- Dugme "Gotov sam": kad su svi gotovi, runda ide dalje bez čekanja.
- Automatski testovi bodovanja i podjele tržnice: `npm test`.

## Šta je novo u v3
- **Specijalni kuhari:** svaki igrač na početku dobija 2 različita tajna kuhara (11 mogućih: šest majstora namirnica, Perfekcionista, Kockar, Kralj trojki, Sakupljač, Inspektor). Bodovi se računaju u `scoring.js` (`CHEFS`, `chefPoints`). Vlasnik vidi svoje kuhare i trenutne bodove, a protivnici ih vide tek na kraju.
- **Logičan raspored:** namirnice u receptima i inventaru uvijek su grupisane po vrsti (sortira server, `sortByTypes`).
- **Mobilni prikaz:** kompaktna tržnica (5 kolona), inventar zalijepljen pri dnu ekrana dok raspoređuješ, veće zone za dodir.

## Pokretanje lokalno
1. Node.js 18+.
2. `npm install`
3. `npm start` pa otvori `http://localhost:3000` u 2–3 prozora.

## GitHub i Render
1. Napravi GitHub repozitorij i postavi cijeli sadržaj ovog foldera (`node_modules` se ignoriše).
2. Render: **New + → Web Service**, poveži repozitorij.
3. Build Command: `npm install`, Start Command: `npm start`. Render sam postavlja `PORT`.
4. Koristi tačno jednu instancu (sobe žive u memoriji servera). Na free planu server "zaspi" nakon neaktivnosti, a restart briše aktivne sobe.

## Pravila
- 6 rundi, 10 namirnica po rundi (60 jedinstvenih figurica, 6 vrsta, vrijednosti 1–10).
- Završen recept: +15 (3 vrste) ili +20 (4 vrste). Tri ili više iste vrste u receptu: +15 po vrsti.
- Neraspoređene namirnice oduzimaju bodove jednake vrijednosti. Neriješeno odlučuje prioritet iz šeste runde.
