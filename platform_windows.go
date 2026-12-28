package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

var (
	winspool          = windows.NewLazySystemDLL("winspool.drv")
	pEnumPrinters     = winspool.NewProc("EnumPrintersW")
	pGetDefault       = winspool.NewProc("GetDefaultPrinterW")
	pOpenPrinter      = winspool.NewProc("OpenPrinterW")
	pClosePrinter     = winspool.NewProc("ClosePrinter")
	pStartDocPrinter  = winspool.NewProc("StartDocPrinterW")
	pEndDocPrinter    = winspool.NewProc("EndDocPrinter")
	pAbortPrinter     = winspool.NewProc("AbortPrinter")
	pStartPagePrinter = winspool.NewProc("StartPagePrinter")
	pEndPagePrinter   = winspool.NewProc("EndPagePrinter")
	pWritePrinter     = winspool.NewProc("WritePrinter")
)

// PRINTER_INFO_2W
type printerInfo2 struct {
	ServerName, PrinterName, ShareName, PortName, DriverName *uint16
	Comment, Location                                        *uint16
	DevMode                                                  uintptr
	SepFile, PrintProcessor, Datatype, Parameters            *uint16
	SecurityDescriptor                                       uintptr
	Attributes, Priority, DefaultPriority                    uint32
	StartTime, UntilTime, Status, Jobs, AveragePPM           uint32
}

type docInfo1 struct{ DocName, OutputFile, Datatype *uint16 }

const (
	enumLocal          = 0x2
	enumConnections    = 0x4
	attrWorkOffline    = 0x400
	statusOffline      = 0x80
	insufficientBuffer = windows.ERROR_INSUFFICIENT_BUFFER
)

func enumPrinters() ([]printer, error) {
	var need, count uint32
	var buf []byte
	for try := 0; ; try++ {
		var p uintptr
		if len(buf) > 0 {
			p = uintptr(unsafe.Pointer(&buf[0]))
		}
		r, _, err := pEnumPrinters.Call(enumLocal|enumConnections, 0, 2, p, uintptr(len(buf)),
			uintptr(unsafe.Pointer(&need)), uintptr(unsafe.Pointer(&count)))
		if r != 0 {
			break
		}
		if !errors.Is(err, insufficientBuffer) || try > 4 {
			return nil, fmt.Errorf(tr("tidak dapat membaca senarai printer: %w", "could not read the printer list: %w"), err)
		}
		buf = make([]byte, need)
	}
	if count == 0 {
		return nil, nil
	}
	def := defaultPrinter()
	var out []printer
	for _, i := range unsafe.Slice((*printerInfo2)(unsafe.Pointer(&buf[0])), count) {
		n := windows.UTF16PtrToString(i.PrinterName)
		out = append(out, printer{
			Name: n, Driver: windows.UTF16PtrToString(i.DriverName), Port: windows.UTF16PtrToString(i.PortName),
			Offline: i.Attributes&attrWorkOffline != 0 || i.Status&statusOffline != 0,
			Default: n == def,
		})
	}
	runtime.KeepAlive(buf)
	return out, nil
}

func defaultPrinter() string {
	var n uint32
	pGetDefault.Call(0, uintptr(unsafe.Pointer(&n)))
	if n == 0 {
		return ""
	}
	b := make([]uint16, n)
	if r, _, _ := pGetDefault.Call(uintptr(unsafe.Pointer(&b[0])), uintptr(unsafe.Pointer(&n))); r == 0 {
		return ""
	}
	return windows.UTF16ToString(b)
}

// printRaw menghantar arahan TSPL terus ke printer tanpa diubah oleh pemacu.
func printRaw(name, title string, data []byte) (err error) {
	if len(data) == 0 {
		return errors.New(tr("tiada data untuk dicetak", "nothing to print"))
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pn, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return err
	}
	tn, err := windows.UTF16PtrFromString(title)
	if err != nil {
		return err
	}
	raw, _ := windows.UTF16PtrFromString("RAW")
	var h uintptr
	if r, _, e := pOpenPrinter.Call(uintptr(unsafe.Pointer(pn)), uintptr(unsafe.Pointer(&h)), 0); r == 0 {
		return fmt.Errorf(tr("printer %q tidak dapat dibuka: %w", "printer %q could not be opened: %w"), name, e)
	}
	defer pClosePrinter.Call(h)
	di := docInfo1{DocName: tn, Datatype: raw}
	if r, _, e := pStartDocPrinter.Call(h, 1, uintptr(unsafe.Pointer(&di))); r == 0 {
		return fmt.Errorf(tr("kerja cetak tidak dapat dimulakan: %w", "the print job could not be started: %w"), e)
	}
	ok := false
	defer func() {
		if !ok {
			pAbortPrinter.Call(h)
		}
	}()
	if r, _, e := pStartPagePrinter.Call(h); r == 0 {
		return fmt.Errorf(tr("halaman tidak dapat dimulakan: %w", "the page could not be started: %w"), e)
	}
	for rest := data; len(rest) > 0; {
		n := min(len(rest), 1<<20)
		var wrote uint32
		r, _, e := pWritePrinter.Call(h, uintptr(unsafe.Pointer(&rest[0])), uintptr(n), uintptr(unsafe.Pointer(&wrote)))
		if r == 0 || wrote == 0 {
			return fmt.Errorf(tr("data tidak dapat dihantar ke printer: %w", "the data could not be sent to the printer: %w"), e)
		}
		rest = rest[wrote:]
	}
	if r, _, e := pEndPagePrinter.Call(h); r == 0 {
		return fmt.Errorf(tr("halaman tidak dapat ditamatkan: %w", "the page could not be finished: %w"), e)
	}
	if r, _, e := pEndDocPrinter.Call(h); r == 0 {
		return fmt.Errorf(tr("kerja cetak tidak dapat ditamatkan: %w", "the print job could not be finished: %w"), e)
	}
	ok = true
	return nil
}

func documentsDir() (string, error) {
	return windows.KnownFolderPath(windows.FOLDERID_Documents, 0)
}

func fatalBox(msg string) {
	t, _ := windows.UTF16PtrFromString(msg)
	c, _ := windows.UTF16PtrFromString("CetakLabel")
	_, _ = windows.MessageBox(0, t, c, windows.MB_OK|windows.MB_ICONERROR)
}

func runWindow(url, dataDir string, srv *server, browser bool) error {
	runtime.LockOSThread()
	if v, err := webviewloader.GetInstalledVersion(); !browser && err == nil && v != "" {
		w := webview2.NewWithOptions(webview2.WebViewOptions{
			AutoFocus: true,
			DataPath:  filepath.Join(dataDir, "webview"),
			WindowOptions: webview2.WindowOptions{
				Title: "CetakLabel", Width: 1360, Height: 860, IconId: 1, Center: true,
			},
		})
		if w != nil {
			defer w.Destroy()
			w.SetSize(1000, 640, webview2.HintMin)
			w.Navigate(url)
			w.Run()
			return nil
		}
	}
	return runInBrowser(url, dataDir, srv)
}

// runInBrowser digunakan apabila WebView2 tiada pada komputer.
func runInBrowser(url, dataDir string, srv *server) error {
	started := false
	for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		for _, rel := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
			exe := filepath.Join(os.Getenv(env), rel)
			if _, err := os.Stat(exe); err == nil && !started {
				started = exec.Command(exe, "--app="+url, "--user-data-dir="+filepath.Join(dataDir, "browser")).Start() == nil
			}
		}
	}
	if !started {
		if err := exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start(); err != nil {
			return fmt.Errorf(tr("tidak dapat membuka pelayar: %w", "could not open a browser: %w"), err)
		}
	}
	idle := 0
	for idle < 15 {
		time.Sleep(time.Second)
		if srv.clients.Load() > 0 {
			idle = 0
		} else {
			idle++
		}
	}
	return nil
}
