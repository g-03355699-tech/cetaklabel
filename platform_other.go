//go:build !windows

package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// Untuk pembangunan sahaja: "mencetak" ke dalam folder CETAKLABEL_OUT.
func enumPrinters() ([]printer, error) {
	return []printer{{Name: "PDF Ujian", Driver: "PDF", Port: "FILE:", Default: true}, {Name: "Xprinter XP-420B", Driver: "Xprinter XP-420B", Port: "USB001"}}, nil
}

func printRaw(_, _ string, data []byte) error {
	d := os.Getenv("CETAKLABEL_OUT")
	if d == "" {
		return errors.New("CETAKLABEL_OUT tidak ditetapkan")
	}
	return os.WriteFile(filepath.Join(d, fmt.Sprintf("%d.prn", time.Now().UnixNano())), data, 0o644)
}

func documentsDir() (string, error) {
	h, err := os.UserHomeDir()
	return filepath.Join(h, "Documents"), err
}

func fatalBox(msg string) { fmt.Fprintln(os.Stderr, msg) }

func runWindow(string, string, *server, bool) error {
	return errors.New("tetingkap hanya disokong pada Windows; guna -serve")
}
