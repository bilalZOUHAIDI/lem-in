package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"

	"lem-in/antfarm"
)

type solveRequest struct {
	Input string `json:"input"`
}

type solveResponse struct {
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
	// Solution data
	Ants        int                      `json:"ants,omitempty"`
	Rooms       map[string]*antfarm.Room `json:"rooms,omitempty"`
	Links       [][2]string              `json:"links,omitempty"`
	Start       string                   `json:"start,omitempty"`
	End         string                   `json:"end,omitempty"`
	Paths       [][]string               `json:"paths,omitempty"`
	Turns       []antfarm.Turn           `json:"turns,omitempty"`
	SolveTimeMs float64                  `json:"solveTimeMs,omitempty"`
}

func solveHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req solveRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respondJSON(w, http.StatusBadRequest, solveResponse{OK: false, Error: "invalid request body"})
		return
	}

	farm, err := antfarm.ParseInput(req.Input)
	if err != nil {
		respondJSON(w, http.StatusBadRequest, solveResponse{OK: false, Error: err.Error()})
		return
	}

	solution, err := antfarm.Solve(farm)
	if err != nil {
		respondJSON(w, http.StatusBadRequest, solveResponse{OK: false, Error: err.Error()})
		return
	}

	respondJSON(w, http.StatusOK, solveResponse{
		OK:          true,
		Ants:        solution.Ants,
		Rooms:       solution.Rooms,
		Links:       solution.Links,
		Start:       solution.Start,
		End:         solution.End,
		Paths:       solution.Paths,
		Turns:       solution.Turns,
		SolveTimeMs: solution.SolveTimeMs,
	})
}

func respondJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	mux := http.NewServeMux()

	// API
	mux.HandleFunc("/api/solve", solveHandler)
	mux.HandleFunc("/api/health", func(w http.ResponseWriter, r *http.Request) {
		respondJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("/test0.txt", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, "test0.txt")
	})

	// Static files
	staticDir := filepath.Join("static")
	fs := http.FileServer(http.Dir(staticDir))
	mux.Handle("/", fs)

	addr := ":" + port
	fmt.Printf("Lem-in visualizer server listening on http://localhost%s\n", addr)
	log.Fatal(http.ListenAndServe(addr, mux))
}
