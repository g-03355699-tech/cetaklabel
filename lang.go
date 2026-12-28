package main

import (
	"encoding/json"
	"sync/atomic"
)

var english atomic.Bool

// readLanguage mengambil bahasa pilihan daripada tetapan yang disimpan.
func readLanguage(state []byte) {
	var s struct {
		Prefs struct {
			Lang string `json:"lang"`
		} `json:"prefs"`
	}
	if json.Unmarshal(state, &s) == nil {
		english.Store(s.Prefs.Lang == "en")
	}
}

func language() string {
	if english.Load() {
		return "en"
	}
	return "ms"
}

func tr(ms, en string) string {
	if english.Load() {
		return en
	}
	return ms
}
