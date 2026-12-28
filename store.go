package main

import (
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const ext = ".label"

type store struct{ labelDir, dataDir string }

type labelInfo struct {
	Name     string    `json:"name"`
	Modified time.Time `json:"modified"`
}

func newStore() (*store, error) {
	docs, err := documentsDir()
	if err != nil {
		return nil, err
	}
	cfg, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	s := &store{labelDir: filepath.Join(docs, "CetakLabel"), dataDir: filepath.Join(cfg, "CetakLabel")}
	for _, d := range []string{s.labelDir, s.dataDir} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			return nil, err
		}
	}
	readLanguage(s.state())
	return s, nil
}

func (s *store) path(name string) (string, error) {
	if name == "" || name != strings.TrimSpace(name) || len([]rune(name)) > 100 {
		return "", errors.New(tr("nama label tidak sah", "the label name is not valid"))
	}
	if strings.ContainsAny(name, `<>:"/\|?*`) || strings.HasPrefix(name, ".") || strings.HasSuffix(name, ".") {
		return "", errors.New(tr(`nama label tidak boleh mengandungi < > : " / \ | ? * atau bermula/berakhir dengan titik`, `a label name cannot contain < > : " / \ | ? * or start or end with a dot`))
	}
	for _, r := range name {
		if r < 32 {
			return "", errors.New(tr("nama label tidak sah", "the label name is not valid"))
		}
	}
	base, _, _ := strings.Cut(strings.ToUpper(name), ".")
	base = strings.TrimSpace(base)
	dev := base == "CON" || base == "PRN" || base == "AUX" || base == "NUL"
	if len(base) == 4 && (strings.HasPrefix(base, "COM") || strings.HasPrefix(base, "LPT")) && base[3] >= '0' && base[3] <= '9' {
		dev = true
	}
	if dev {
		return "", errors.New(tr("nama ini dikhaskan oleh Windows", "Windows reserves this name"))
	}
	return filepath.Join(s.labelDir, name+ext), nil
}

func (s *store) list() ([]labelInfo, error) {
	es, err := os.ReadDir(s.labelDir)
	if err != nil {
		return nil, err
	}
	out := []labelInfo{}
	for _, e := range es {
		if e.IsDir() || !strings.EqualFold(filepath.Ext(e.Name()), ext) {
			continue
		}
		if fi, err := e.Info(); err == nil {
			out = append(out, labelInfo{e.Name()[:len(e.Name())-len(ext)], fi.ModTime()})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Modified.After(out[j].Modified) })
	return out, nil
}

func (s *store) load(name string) ([]byte, error) {
	p, err := s.path(name)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(p)
}

func (s *store) save(name string, b []byte, overwrite bool) error {
	p, err := s.path(name)
	if err != nil {
		return err
	}
	if !overwrite {
		if _, err := os.Stat(p); err == nil {
			return os.ErrExist
		}
	}
	return writeAtomic(p, b)
}

func (s *store) remove(name string) error {
	p, err := s.path(name)
	if err != nil {
		return err
	}
	return os.Remove(p)
}

func (s *store) state() []byte {
	b, err := os.ReadFile(filepath.Join(s.dataDir, "state.json"))
	if err != nil || len(b) == 0 {
		return []byte("{}")
	}
	return b
}

func (s *store) setState(b []byte) error {
	readLanguage(b)
	return writeAtomic(filepath.Join(s.dataDir, "state.json"), b)
}

func writeAtomic(p string, b []byte) error {
	f, err := os.CreateTemp(filepath.Dir(p), ".tmp-*")
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = os.Rename(f.Name(), p)
	}
	if err != nil {
		_ = os.Remove(f.Name())
	}
	return err
}
