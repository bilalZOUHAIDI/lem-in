package main

import (
	"bufio"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"lem-in/antfarm"
)

func main() {
	showStats := flag.Bool("stats", false, "print solver statistics to stderr")
	verify := flag.Bool("verify", false, "verify solution rules before outputting")
	jsonOut := flag.Bool("json", false, "output solution as JSON")
	flag.Usage = func() {
		fmt.Fprintln(os.Stderr, "Usage: lem-in [flags] <filename | ->")
		flag.PrintDefaults()
	}
	flag.Parse()

	var data []byte
	var err error

	if flag.NArg() == 0 || flag.Arg(0) == "-" {
		// Check if stdin has data or is a terminal
		stat, _ := os.Stdin.Stat()
		if flag.NArg() == 0 && (stat.Mode()&os.ModeCharDevice) != 0 {
			flag.Usage()
			os.Exit(1)
		}
		data, err = io.ReadAll(os.Stdin)
	} else {
		data, err = os.ReadFile(flag.Arg(0))
	}

	if err != nil {
		fmt.Fprintf(os.Stderr, "ERROR: invalid data format, cannot read input: %v\n", err)
		os.Exit(1)
	}

	input := string(data)
	farm, err := antfarm.ParseInput(input)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}

	solution, err := antfarm.Solve(farm)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}

	if *verify {
		if err := antfarm.VerifySolution(farm, solution); err != nil {
			fmt.Fprintf(os.Stderr, "ERROR: solution verification failed: %v\n", err)
			os.Exit(1)
		}
	}

	if *jsonOut {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		if err := enc.Encode(solution); err != nil {
			fmt.Fprintf(os.Stderr, "ERROR: failed to encode JSON: %v\n", err)
			os.Exit(1)
		}
	} else {
		w := bufio.NewWriter(os.Stdout)
		// Print original input followed by a blank line
		trimmed := strings.TrimRight(input, "\r\n")
		w.WriteString(trimmed)
		w.WriteString("\n\n")

		// Print turns
		for _, turn := range solution.Turns {
			for i, m := range turn {
				if i > 0 {
					w.WriteByte(' ')
				}
				fmt.Fprintf(w, "L%d-%s", m.Ant, m.Room)
			}
			w.WriteByte('\n')
		}
		w.Flush()
	}

	if *showStats {
		fmt.Fprintf(os.Stderr, "\n--- Stats ---\n")
		fmt.Fprintf(os.Stderr, "Ants: %d | Rooms: %d | Links: %d\n", solution.Ants, len(solution.Rooms), len(solution.Links))
		fmt.Fprintf(os.Stderr, "Disjoint paths used: %d\n", len(solution.Paths))
		for i, p := range solution.Paths {
			fmt.Fprintf(os.Stderr, "  Path %d (len %d): %s\n", i+1, len(p)-1, strings.Join(p, " -> "))
		}
		fmt.Fprintf(os.Stderr, "Total turns: %d | Solve time: %.3f ms\n", len(solution.Turns), solution.SolveTimeMs)
	}
}
