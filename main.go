// CetakLabel: pereka dan pencetak label untuk printer TSPL seperti Xprinter XP-420B.
package main

import (
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
)

const version = "0.6.1"

func main() {
	serveOnly := flag.Bool("serve", false, "jalankan pelayan sahaja, tanpa tetingkap (untuk ujian)")
	listPrinters := flag.Bool("printers", false, "senaraikan printer dan keluar")
	rawPrinter := flag.String("raw", "", "hantar fail terus ke printer ini dan keluar")
	browser := flag.Bool("browser", false, "guna pelayar biasa jika tetingkap program tidak terbuka")
	flag.Parse()

	if *listPrinters {
		ps, err := enumPrinters()
		if err != nil {
			log.Fatal(err)
		}
		for _, p := range ps {
			fmt.Printf("%s\t%s\t%s\n", p.Name, p.Driver, p.Port)
		}
		return
	}
	if *rawPrinter != "" {
		if err := printFile(*rawPrinter, flag.Arg(0)); err != nil {
			log.Fatal(err)
		}
		return
	}

	st, err := newStore()
	if err != nil {
		fatalBox(tr("Tidak dapat membuka folder data: ", "Could not open the data folder: ") + err.Error())
		return
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fatalBox(tr("Tidak dapat memulakan program: ", "Could not start the program: ") + err.Error())
		return
	}
	srv := newServer(st, ln.Addr().String())
	go func() { _ = http.Serve(ln, srv) }()

	url := "http://" + ln.Addr().String() + "/?t=" + srv.token + "&lang=" + language()
	if *serveOnly {
		fmt.Println(url)
		select {}
	}
	if err := runWindow(url, st.dataDir, srv, *browser); err != nil {
		fatalBox(err.Error())
	}
}
