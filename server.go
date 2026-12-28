package main

import (
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"strings"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"
	"golang.org/x/text/encoding/charmap"
	"golang.org/x/text/encoding/unicode"
)

//go:embed web
var webFS embed.FS

const (
	maxDoc   = 64 << 20
	maxPrint = 256 << 20
)

type server struct {
	st      *store
	host    string
	token   string
	mux     *http.ServeMux
	clients atomic.Int64
}

func newServer(st *store, host string) *server {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	s := &server{st: st, host: host, token: hex.EncodeToString(b), mux: http.NewServeMux()}
	sub, _ := fs.Sub(webFS, "web")
	s.mux.Handle("GET /", http.FileServerFS(sub))
	s.mux.HandleFunc("GET /api/printers", s.printers)
	s.mux.HandleFunc("POST /api/print", s.print)
	s.mux.HandleFunc("POST /api/table", s.table)
	s.mux.HandleFunc("GET /api/labels", s.labels)
	s.mux.HandleFunc("GET /api/label", s.loadLabel)
	s.mux.HandleFunc("PUT /api/label", s.saveLabel)
	s.mux.HandleFunc("DELETE /api/label", s.deleteLabel)
	s.mux.HandleFunc("GET /api/state", s.getState)
	s.mux.HandleFunc("PUT /api/state", s.putState)
	s.mux.HandleFunc("GET /api/alive", s.alive)
	return s
}

// ServeHTTP hanya menerima permintaan daripada tetingkap program sendiri. Laman
// web lain pada komputer yang sama tidak boleh mencetak melalui alamat ini.
func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Host != s.host {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/api/") {
		t := r.Header.Get("X-Token")
		if r.URL.Path == "/api/alive" {
			t = r.URL.Query().Get("t")
		}
		if subtle.ConstantTimeCompare([]byte(t), []byte(s.token)) != 1 {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
	s.mux.ServeHTTP(w, r)
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, code int, err error) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
}

func (s *server) printers(w http.ResponseWriter, _ *http.Request) {
	ps, err := enumPrinters()
	if err != nil {
		fail(w, 500, err)
		return
	}
	if ps == nil {
		ps = []printer{}
	}
	reply(w, ps)
}

func (s *server) print(w http.ResponseWriter, r *http.Request) {
	name := r.URL.Query().Get("printer")
	if name == "" {
		fail(w, 400, errors.New(tr("tiada printer dipilih", "no printer selected")))
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPrint))
	if err != nil {
		fail(w, 400, err)
		return
	}
	title := r.URL.Query().Get("title")
	if title == "" {
		title = "CetakLabel"
	}
	if err := printRaw(name, title, data); err != nil {
		fail(w, 500, err)
		return
	}
	reply(w, map[string]int{"bytes": len(data)})
}

func (s *server) labels(w http.ResponseWriter, _ *http.Request) {
	l, err := s.st.list()
	if err != nil {
		fail(w, 500, err)
		return
	}
	reply(w, map[string]any{"dir": s.st.labelDir, "labels": l})
}

func (s *server) loadLabel(w http.ResponseWriter, r *http.Request) {
	b, err := s.st.load(r.URL.Query().Get("name"))
	if err != nil {
		fail(w, 404, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, _ = w.Write(b)
}

func (s *server) saveLabel(w http.ResponseWriter, r *http.Request) {
	b, err := readJSON(w, r)
	if err != nil {
		fail(w, 400, err)
		return
	}
	q := r.URL.Query()
	err = s.st.save(q.Get("name"), b, q.Get("overwrite") == "1")
	if errors.Is(err, os.ErrExist) {
		fail(w, 409, errors.New(tr("nama ini sudah digunakan", "this name is already in use")))
		return
	}
	if err != nil {
		fail(w, 400, err)
		return
	}
	reply(w, true)
}

func (s *server) deleteLabel(w http.ResponseWriter, r *http.Request) {
	if err := s.st.remove(r.URL.Query().Get("name")); err != nil {
		fail(w, 400, err)
		return
	}
	reply(w, true)
}

func (s *server) getState(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, _ = w.Write(s.st.state())
}

func (s *server) putState(w http.ResponseWriter, r *http.Request) {
	b, err := readJSON(w, r)
	if err == nil {
		err = s.st.setState(b)
	}
	if err != nil {
		fail(w, 400, err)
		return
	}
	reply(w, true)
}

func readJSON(w http.ResponseWriter, r *http.Request) ([]byte, error) {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxDoc))
	if err != nil {
		return nil, err
	}
	if !json.Valid(b) {
		return nil, errors.New(tr("data tidak sah", "invalid data"))
	}
	return b, nil
}

// alive kekal terbuka selagi halaman dibuka. Ia digunakan untuk menutup program
// apabila antara muka dipaparkan dalam pelayar, bukan tetingkap sendiri.
func (s *server) alive(w http.ResponseWriter, r *http.Request) {
	f, ok := w.(http.Flusher)
	if !ok {
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	s.clients.Add(1)
	defer s.clients.Add(-1)
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		if _, err := io.WriteString(w, ":\n\n"); err != nil {
			return
		}
		f.Flush()
		select {
		case <-r.Context().Done():
			return
		case <-t.C:
		}
	}
}

func (s *server) table(w http.ResponseWriter, r *http.Request) {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxDoc))
	if err != nil {
		fail(w, 400, err)
		return
	}
	rows, err := parseTable(b)
	if err != nil {
		fail(w, 400, err)
		return
	}
	reply(w, rows)
}

// parseTable membaca Excel (.xlsx) atau CSV/teks dan memulangkan baris. Nilai
// Excel dibaca seperti yang dipaparkan, jadi sifar di depan dalam sel teks kekal.
func parseTable(b []byte) ([][]string, error) {
	var rows [][]string
	if bytes.HasPrefix(b, []byte("PK")) {
		f, err := excelize.OpenReader(bytes.NewReader(b))
		if err != nil {
			return nil, errors.New(tr("fail Excel tidak dapat dibaca", "the Excel file could not be read"))
		}
		defer f.Close()
		rows, err = f.GetRows(f.GetSheetName(f.GetActiveSheetIndex()))
		if err != nil {
			return nil, err
		}
	} else if bytes.HasPrefix(b, []byte{0xD0, 0xCF, 0x11, 0xE0}) {
		return nil, errors.New(tr("fail .xls lama tidak disokong; simpan semula sebagai .xlsx atau CSV", "old .xls files are not supported; save it again as .xlsx or CSV"))
	} else {
		text := decodeText(b)
		cr := csv.NewReader(strings.NewReader(text))
		cr.Comma = sniffComma(text)
		cr.FieldsPerRecord = -1
		cr.LazyQuotes = true
		var err error
		if rows, err = cr.ReadAll(); err != nil {
			return nil, errors.New(tr("fail CSV tidak dapat dibaca: ", "the CSV file could not be read: ") + err.Error())
		}
	}
	out := [][]string{}
	for _, row := range rows {
		if strings.TrimSpace(strings.Join(row, "")) != "" {
			out = append(out, row)
		}
	}
	if len(out) < 2 {
		return nil, errors.New(tr("fail perlu ada baris tajuk dan sekurang-kurangnya satu baris data", "the file needs a header row and at least one row of data"))
	}
	return out, nil
}

func decodeText(b []byte) string {
	if bytes.HasPrefix(b, []byte{0xFF, 0xFE}) || bytes.HasPrefix(b, []byte{0xFE, 0xFF}) {
		if d, err := unicode.UTF16(unicode.LittleEndian, unicode.UseBOM).NewDecoder().Bytes(b); err == nil {
			return string(d)
		}
	}
	b = bytes.TrimPrefix(b, []byte{0xEF, 0xBB, 0xBF})
	if utf8.Valid(b) {
		return string(b)
	}
	d, _ := charmap.Windows1252.NewDecoder().Bytes(b)
	return string(d)
}

func sniffComma(text string) rune {
	line, _, _ := strings.Cut(text, "\n")
	best, n := ',', strings.Count(line, ",")
	for _, c := range []rune{';', '\t', '|'} {
		if k := strings.Count(line, string(c)); k > n {
			best, n = c, k
		}
	}
	return best
}
