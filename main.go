package main

import (
	"fmt"
	"os"

	"lem-in/antfarm"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "Usage: go run . <filename>")
		os.Exit(1)
	}

	filename := os.Args[1]

	data, err := os.ReadFile(filename)
	if err != nil {
		fmt.Fprintf(os.Stderr, "ERROR: invalid data format, cannot read file: %v\n", err)
		os.Exit(1)
	}

	input := string(data)

	// Parse the input
	antFarm, err := antfarm.ParseInput(input)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}

	// Display the content of the file
	fmt.Print(input)

	// Find paths and move ants
	solution, err := antfarm.Solve(antFarm)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}

	// Print moves
	for _, turn := range solution.Turns {
		for i, m := range turn {
			if i > 0 {
				fmt.Print(" ")
			}
			fmt.Printf("L%d-%s", m.Ant, m.Room)
		}
		fmt.Println()
	}
}
