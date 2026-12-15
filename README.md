# Krypto sledovač

Webová aplikace pro sledování kryptoměn a akcií: kryptoměny na hlavní stránce, akcie na samostatné stránce `akcie.html` (odkazy Krypto / Akcie v záhlaví). Obě mají oblíbené, portfolio, svíčkový graf se signálem koupit / prodat / držet a statistický výhled ceny.

- Kryptoměny: top 100 mincí z veřejného API CoinGecko, obnova každou minutu.
- Akcie: seznam v `watchlist.json` (pole `stocks`, tickery z Yahoo Finance, např. `AAPL`, `SAP.DE`, `CEZ.PR`). Hlídač v GitHub Actions je každých 30 minut stáhne z Yahoo Finance a uloží do větve `data`, odkud je aplikace čte. Ceny jsou proto až 30 minut staré.
- Upozornění přes ntfy: oblíbené mince (`coins`, `days`) i akcie (`stockFavs`, `stockDays`) ve `watchlist.json`.

Spuštění: otevřete adresu GitHub Pages v Safari a zvolte Sdílet → Přidat na plochu.

Nejde o investiční doporučení.
