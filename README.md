# Tajni recept je ljubav

Multiplayer kuharska igra za 2-3 igrača (HTML, CSS, vanilla JS, Node.js, Express, Socket.IO).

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
3. `npm start` pa otvori `http://localhost:3000` u 2-3 prozora.

## GitHub i Render
1. Napravi GitHub repozitorij i postavi cijeli sadržaj ovog foldera (`node_modules` se ignoriše).
2. Render: **New + → Web Service**, poveži repozitorij.
3. Build Command: `npm install`, Start Command: `npm start`. Render sam postavlja `PORT`.
4. Koristi tačno jednu instancu (sobe žive u memoriji servera). Na free planu server "zaspi" nakon neaktivnosti, a restart briše aktivne sobe.

## Pravila
- 6 rundi, 10 namirnica po rundi (60 jedinstvenih figurica, 6 vrsta, vrijednosti 1-10).
- Završen recept: +15 (3 vrste) ili +20 (4 vrste). Tri ili više iste vrste u receptu: +15 po vrsti.
- Neraspoređene namirnice oduzimaju bodove jednake vrijednosti. Neriješeno odlučuje prioritet iz šeste runde.


## v4: slike i Michelinov dvoboj

**Slike.** Namirnice (`public/assets/ingredients/<vrsta>.png`) i kuhari (`public/assets/chefs/<id>.png`) su povezani u igru. Kuhari su male sličice u gornjoj traci i ne zauzimaju mjesto; dodir otvara popover s opisom i bodovima. Nova slika se dodaje tako da se zamijeni PNG istog imena.

**Michelinov dvoboj (runde 4, 5 i 6).**
- Ispod tri recepta svaki igrač ima zonu dvoboja. Namirnica se odabere iz inventara (dodir, prevlačenje ili dugme „U dvoboj“) i zaključa dugmetom „Zaključaj namirnicu“.
- Izbori su tajni (server ih ne šalje protivnicima). Na kraju runde se svi otkrivaju istovremeno, a server računa pobjednika.
- Veća vrijednost pobjeđuje, ali **1 ruši 10**. Isti iznosi se poništavaju.
- Zvjezdicu dobija samo igrač koji strogo pobijedi **sve** protivnike, pa ciklus od trojice (npr. 1 > 10 > 9 > 1) ne daje ništa.
- Ko ne postavi namirnicu, gubi taj dvoboj (ako niko ne postavi, nema pobjednika).
- Postavljena namirnica se troši zauvijek. Ne vraća se u inventar niti u recepte.
- Bodovi: 1 zvjezdica +25, 2 zvjezdice +50, **3 zvjezdice = automatska pobjeda**.
- Izbor koji je odabran, ali nezaključan kad se pritisne „Gotov sam“ ili istekne vrijeme, zaključava se automatski. Runde s dvobojem imaju 45 s za raspoređivanje.

Pravila su u `scoring.js` (`duelCompare`, `resolveDuel`) i pokrivena testovima: `npm test`.


## v5: glatkoća i preimenovanje
- Igra se sada zove **Tajni recept je ljubav** (naslov, stranica, README, health endpoint).
- **Trenutni odziv:** izbor s pijace se odmah označi i zaštićen je od dvostrukog dodira; uzeta namirnica ostavlja prazno mjesto, pa se ostale ne pomjeraju. Premještanje namirnica među receptima i inventarom prikazuje se odmah, a server samo potvrđuje (ack), bez titranja i vraćanja unazad.
- **Tajmer za izbor u draftu:** svaki igrač ima 30 s da izabere namirnicu. Ako ne stigne, server bira umjesto njega (nasumično među otkrivenim) pa partija nikad ne zastane. Vrijeme se mijenja varijablom okruženja `PICK_MS` (u milisekundama), a `PICK_MS=0` isključuje tajmer.
- Glatki prijelazi među ekranima, automatsko skrolanje na vrh pri promjeni faze, brži prikaz otvorene gajbe.
- HTML, CSS i JS se provjeravaju pri svakom učitavanju (ETag), pa nova verzija stiže odmah nakon deploya.


## v6: balans kuhara i izlazak iz sobe
**Balans kuhara.** Simulacija desetina hiljada partija (2 i 3 igrača) pokazala je da su Sakupljač (+15 po vrsti, ~80 bodova prosječno), Kockar (+5 po gajbi) i Kralj trojki bili znatno jači od Majstora i Perfekcionista. Vrijednosti su sada na jednom mjestu u `scoring.js` (`CHEF_VALUES`), opisi kuhara se generišu iz njih:

| Kuhar | Prije | Sada |
|---|---|---|
| Sakupljač | +15 po vrsti (svih 6 = 90) | +4 po vrsti, svih 6 = +36 |
| Kockar | +5 po gajbi | +3 po gajbi |
| Kralj trojki | +10 po trojci | +7 po trojci |
| Perfekcionista | +10 po receptu | +20 po receptu |
| Majstor ribe / mesa | +5 po komadu | +7 po komadu |
| Ostali majstori | +5 po komadu | +6 po komadu |
| Inspektor | +15 po namirnici | +13 po namirnici |

Nakon izmjena, udio pobjeda igrača koji drži pojedinog kuhara je u rasponu ~30-38% (3 igrača, osnovica 33%) i ~44-56% (2 igrača, osnovica 50%), umjesto ranijih ~21-75%. Ako poželiš dalje podešavati, mijenjaj samo `CHEF_VALUES`.

**Izlazak iz sobe.** U lobiju je dugme „Izađi iz sobe", a u toku partije dugme „Izađi" u gornjoj traci (traži potvrdu). Izlazak iz lobija odmah uklanja igrača (host se prebacuje, prazna soba se briše). Izlazak usred partije označava igrača kao napustio, a ostali nastavljaju.
