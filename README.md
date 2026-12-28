# CetakLabel

Program Windows untuk mereka dan mencetak label pada printer Xprinter XP-420B (TSPL, 203 dpi). Antara muka tersedia dalam Bahasa Malaysia dan Inggeris.

*A Windows label designer for the Xprinter XP-420B (TSPL, 203 dpi), with a Malay and English interface.*

![Tetingkap utama](docs/tetingkap-utama.png)

## Ciri

- Reka label apa-apa saiz sehingga 108 mm lebar: teks, kod bar, kod QR, gambar, garisan dan kotak.
- Guna fon dalaman printer (TSPL, EPL dan ZPL) untuk cetakan yang tajam, atau fon Windows.
- Cetak banyak label daripada Excel atau CSV.
- Label komponen: satu label dibahagi kepada kotak kecil tiga baris (nilai, pakej, spesifikasi) dengan tanda potong.
- Label untuk magazin pita SMD, dengan kod QR.
- Import CSV daripada ComStock.

![Label komponen](docs/label-komponen.png)

## Bina

Perlu Go 1.27 atau lebih baharu.

```sh
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -H windowsgui" -o dist/CetakLabel.exe .
```

Jalankan `go-winres make --arch amd64` dahulu jika ikon atau nombor versi dalam `winres/` berubah.

Pembangunan tanpa Windows: `CETAKLABEL_OUT=/tmp go run . -serve`. Data cetakan disimpan sebagai fail `.prn` dalam folder itu.

## Guna

- Label disimpan dalam `Documents\CetakLabel`.
- Jika tetingkap tidak terbuka, jalankan `CetakLabel.exe -browser`.

## Susunan kod

| Fail | Kegunaan |
| --- | --- |
| `web/render.js` | Menukar reka bentuk kepada TSPL |
| `web/app.js` | Antara muka utama |
| `web/comp.js` | Label komponen berkotak |
| `web/magazine.js`, `web/magazine-ui.js` | Label magazin SMD |
| `web/comstock.js` | Import ComStock |
| `web/i18n.js` | Terjemahan; BM ialah teks asal |
| `platform_windows.go` | Menghantar data ke Windows spooler |

## Penghargaan

- Ukuran label magazin SMD mengikut [im-AMS/smd-tape-magazine](https://github.com/im-AMS/smd-tape-magazine) (CC BY-NC-SA 4.0).
- [bwip-js](https://github.com/metafloor/bwip-js) (`web/bwip-js-LICENSE.txt`)
- Ikon [Lucide](https://lucide.dev), lesen ISC (`web/icons-LICENSE.txt`)
- Fon Barlow Semi Condensed, SIL Open Font License (`web/fonts/OFL.txt`)
