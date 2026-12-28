package main

import "os"

type printer struct {
	Name    string `json:"name"`
	Driver  string `json:"driver"`
	Port    string `json:"port"`
	Offline bool   `json:"offline"`
	Default bool   `json:"default"`
}

func printFile(name, path string) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return printRaw(name, "CetakLabel", b)
}
