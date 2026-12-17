package antfarm

import (
	"os"
	"strings"
	"testing"
)

func TestParseValidInput(t *testing.T) {
	input := `3
##start
0 1 0
1 5 0
##end
2 9 0
0-1
1-2
`
	farm, err := ParseInput(input)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if farm.Ants != 3 {
		t.Errorf("expected 3 ants, got %d", farm.Ants)
	}
	if farm.Start != "0" {
		t.Errorf("expected start room '0', got '%s'", farm.Start)
	}
	if farm.End != "2" {
		t.Errorf("expected end room '2', got '%s'", farm.End)
	}
	if len(farm.Rooms) != 3 {
		t.Errorf("expected 3 rooms, got %d", len(farm.Rooms))
	}
}

func TestParseErrors(t *testing.T) {
	cases := []struct {
		name    string
		input   string
		wantErr string
	}{
		{
			name:    "missing start",
			input:   "3\n0 1 0\n##end\n1 5 0\n0-1\n",
			wantErr: "no start room found",
		},
		{
			name:    "missing end",
			input:   "3\n##start\n0 1 0\n1 5 0\n0-1\n",
			wantErr: "no end room found",
		},
		{
			name:    "invalid ants",
			input:   "abc\n##start\n0 1 0\n##end\n1 5 0\n0-1\n",
			wantErr: "invalid number of ants",
		},
		{
			name:    "zero ants",
			input:   "0\n##start\n0 1 0\n##end\n1 5 0\n0-1\n",
			wantErr: "invalid number of ants",
		},
		{
			name:    "duplicate room",
			input:   "3\n##start\n0 1 0\n0 5 0\n##end\n1 9 0\n0-1\n",
			wantErr: "duplicate room",
		},
		{
			name:    "link to unknown room",
			input:   "3\n##start\n0 1 0\n##end\n1 5 0\n0-99\n",
			wantErr: "link to unknown room",
		},
		{
			name:    "self link",
			input:   "3\n##start\n0 1 0\n##end\n1 5 0\n0-0\n",
			wantErr: "room links to itself",
		},
		{
			name:    "room starting with L",
			input:   "3\n##start\nL0 1 0\n##end\n1 5 0\nL0-1\n",
			wantErr: "invalid room name",
		},
		{
			name:    "duplicate ##start",
			input:   "3\n##start\n0 1 0\n##start\n1 5 0\n##end\n2 9 0\n0-2\n",
			wantErr: "duplicate ##start",
		},
		{
			name:    "##start at EOF",
			input:   "3\n##end\n1 5 0\n##start\n",
			wantErr: "##start not followed by a room",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := ParseInput(tc.input)
			if err == nil {
				t.Fatalf("expected error containing %q, got nil", tc.wantErr)
			}
			if !strings.Contains(err.Error(), tc.wantErr) {
				t.Errorf("expected error containing %q, got %v", tc.wantErr, err)
			}
		})
	}
}

func TestParseCRLF(t *testing.T) {
	input := "2\r\n##start\r\n0 1 0\r\n##end\r\n1 5 0\r\n0-1\r\n"
	farm, err := ParseInput(input)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	sol, err := Solve(farm)
	if err != nil {
		t.Fatalf("unexpected solve error: %v", err)
	}
	if err := VerifySolution(farm, sol); err != nil {
		t.Fatalf("verification failed: %v", err)
	}
}

func TestSolveSimplePath(t *testing.T) {
	input := `3
##start
0 1 0
1 5 0
##end
2 9 0
0-1
1-2
`
	farm, err := ParseInput(input)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	sol, err := Solve(farm)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if err := VerifySolution(farm, sol); err != nil {
		t.Fatalf("verification failed: %v", err)
	}
	// 3 ants, path length 2 -> 2 + 3 - 1 = 4 turns
	if len(sol.Turns) != 4 {
		t.Errorf("expected 4 turns, got %d", len(sol.Turns))
	}
}

func TestSolveNoPath(t *testing.T) {
	input := `3
##start
0 1 0
##end
1 5 0
`
	farm, err := ParseInput(input)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	_, err = Solve(farm)
	if err == nil {
		t.Fatal("expected error for no path between start and end")
	}
}

func TestSolveDirectStartEnd(t *testing.T) {
	input := `2
##start
0 1 0
##end
1 5 0
0-1
`
	farm, err := ParseInput(input)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	sol, err := Solve(farm)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if err := VerifySolution(farm, sol); err != nil {
		t.Fatalf("verification failed: %v", err)
	}
	if len(sol.Turns) != 1 || len(sol.Turns[0]) != 2 {
		t.Errorf("expected 1 turn with 2 moves, got %d turns, %d moves in turn 0", len(sol.Turns), len(sol.Turns[0]))
	}
}

func TestSolveSuurballeUncrossing(t *testing.T) {
	// Classic trap: greedy shortest path S-A-B-E blocks both S-C-B and A-D-E.
	// Optimal max-flow cancels A-B to yield two disjoint paths of length 3:
	// S-A-D-E and S-C-B-E, solving 10 ants in 7 turns instead of 12.
	input := `10
##start
S 0 0
A 1 1
B 2 1
C 1 -1
D 2 -1
##end
E 3 0
S-A
A-B
B-E
S-C
C-B
A-D
D-E
`
	farm, err := ParseInput(input)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	sol, err := Solve(farm)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if err := VerifySolution(farm, sol); err != nil {
		t.Fatalf("verification failed: %v", err)
	}
	if len(sol.Paths) != 2 {
		t.Errorf("expected 2 disjoint paths, got %d: %v", len(sol.Paths), sol.Paths)
	}
	if len(sol.Turns) != 7 {
		t.Errorf("expected 7 optimal turns, got %d", len(sol.Turns))
	}
}

func TestSolveDifferentPathLengths(t *testing.T) {
	// Path 1: S-A-E (length 2)
	// Path 2: S-B-C-D-F-E (length 5)
	// With 3 ants: only Path 1 should be used -> 4 turns (not 5!).
	input3 := `3
##start
S 0 0
A 1 1
B 1 -1
C 2 -1
D 3 -1
F 4 -1
##end
E 5 0
S-A
A-E
S-B
B-C
C-D
D-F
F-E
`
	farm3, err := ParseInput(input3)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	sol3, err := Solve(farm3)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if err := VerifySolution(farm3, sol3); err != nil {
		t.Fatalf("verification failed: %v", err)
	}
	if len(sol3.Turns) != 4 {
		t.Errorf("expected 4 turns for 3 ants, got %d", len(sol3.Turns))
	}

	// With 20 ants: both paths should be used -> ceil((20+2+5)/2)-1 = 13 turns.
	input20 := strings.Replace(input3, "3\n", "20\n", 1)
	farm20, err := ParseInput(input20)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	sol20, err := Solve(farm20)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if err := VerifySolution(farm20, sol20); err != nil {
		t.Fatalf("verification failed: %v", err)
	}
	if len(sol20.Paths) != 2 {
		t.Errorf("expected 2 paths for 20 ants, got %d", len(sol20.Paths))
	}
	if len(sol20.Turns) != 13 {
		t.Errorf("expected 13 optimal turns for 20 ants, got %d", len(sol20.Turns))
	}
}

func readTest0(tb testing.TB) []byte {
	tb.Helper()
	for _, p := range []string{"../test0.txt", "test0.txt"} {
		if data, err := os.ReadFile(p); err == nil {
			return data
		}
	}
	tb.Fatalf("failed to read test0.txt from ../test0.txt or test0.txt")
	return nil
}

func TestSolveTest0File(t *testing.T) {
	data := readTest0(t)
	farm, err := ParseInput(string(data))
	if err != nil {
		t.Fatalf("unexpected parse error: %v", err)
	}
	sol, err := Solve(farm)
	if err != nil {
		t.Fatalf("unexpected solve error: %v", err)
	}
	if err := VerifySolution(farm, sol); err != nil {
		t.Fatalf("verification failed: %v", err)
	}
	t.Logf("test0.txt solved in %d turns using %d paths (%.3f ms)", len(sol.Turns), len(sol.Paths), sol.SolveTimeMs)
}

func BenchmarkSolveTest0(b *testing.B) {
	data := readTest0(b)
	farm, err := ParseInput(string(data))
	if err != nil {
		b.Fatalf("unexpected parse error: %v", err)
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_, err := Solve(farm)
		if err != nil {
			b.Fatal(err)
		}
	}
}
