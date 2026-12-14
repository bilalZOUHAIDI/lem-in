package main

import (
	"container/list"
	"fmt"
	"sort"
)

// path is a sequence of room names from start to end.
type path []string

// solve finds paths from start to end and simulates moving all ants.
func solve(farm *AntFarm) ([][]string, error) {
	paths := findShortestPaths(farm)
	if len(paths) == 0 {
		return nil, fmt.Errorf("ERROR: invalid data format, no path between start and end")
	}

	// Sort paths by length (shorter first)
	sort.Slice(paths, func(i, j int) bool {
		return len(paths[i]) < len(paths[j])
	})

	return simulateAnts(farm, paths), nil
}

func findShortestPaths(farm *AntFarm) []path {
	// BFS from start to compute distances
	dist := bfsDistances(farm, farm.Start)
	if _, ok := dist[farm.End]; !ok {
		return nil
	}

	// DFS from start, only following edges that increase distance by 1
	// (i.e., moving toward the end along shortest paths)
	var paths []path
	var current path
	visited := make(map[string]bool)

	var dfs func(node string)
	dfs = func(node string) {
		current = append(current, node)
		visited[node] = true

		if node == farm.End {
			p := make(path, len(current))
			copy(p, current)
			paths = append(paths, p)
		} else {
			for _, neighbor := range farm.Links[node] {
				if !visited[neighbor] && dist[neighbor] == dist[node]+1 {
					dfs(neighbor)
				}
			}
		}

		visited[node] = false
		current = current[:len(current)-1]
	}

	dfs(farm.Start)
	return paths
}

// bfsDistances computes distance from start to every reachable room.
func bfsDistances(farm *AntFarm, start string) map[string]int {
	dist := make(map[string]int)
	dist[start] = 0
	q := list.New()
	q.PushBack(start)

	for q.Len() > 0 {
		node := q.Remove(q.Front()).(string)
		for _, neighbor := range farm.Links[node] {
			if _, ok := dist[neighbor]; !ok {
				dist[neighbor] = dist[node] + 1
				q.PushBack(neighbor)
			}
		}
	}
	return dist
}

func simulateAnts(farm *AntFarm, paths []path) [][]string {
	antCount := farm.Ants
	end := farm.End

	// antPath[i] = index of path assigned to ant i (1-indexed)
	antPath := make([]int, antCount+1)
	for i := 1; i <= antCount; i++ {
		antPath[i] = (i - 1) % len(paths)
	}

	// antPos[i] = position index in path for ant i.
	// 0 = at start (not yet entered path), -1 = finished at end.
	antPos := make([]int, antCount+1)
	for i := 1; i <= antCount; i++ {
		antPos[i] = 0
	}

	finished := make([]bool, antCount+1)
	finishedCount := 0

	// roomOccupant tracks which ant is in each intermediate room (0 = empty).
	// Start and end rooms can hold unlimited ants, so we don't track them.
	roomOccupant := make(map[string]int)

	var turns [][]string

	for finishedCount < antCount {
		var moves []string

		// Process ants in reverse order (higher numbers first).
		// This lets ants closer to finishing move first, clearing rooms.
		for ant := antCount; ant >= 1; ant-- {
			if finished[ant] {
				continue
			}

			p := paths[antPath[ant]]

			if antPos[ant] == 0 {
				// Ant is at start. Try to enter first room of its path.
				if len(p) < 2 {
					continue
				}
				firstRoom := p[1]

				if firstRoom == end {
					// Direct link start -> end
					moves = append(moves, fmt.Sprintf("L%d-%s", ant, end))
					finished[ant] = true
					finishedCount++
					antPos[ant] = -1
				} else if roomOccupant[firstRoom] == 0 {
					roomOccupant[firstRoom] = ant
					antPos[ant] = 1
					moves = append(moves, fmt.Sprintf("L%d-%s", ant, firstRoom))
				}
			} else if antPos[ant] > 0 {
				// Ant is on the path at position antPos[ant].
				curIdx := antPos[ant]
				if curIdx >= len(p)-1 {
					continue
				}
				nextRoom := p[curIdx+1]
				curRoom := p[curIdx]

				if nextRoom == end {
					// Move to end
					roomOccupant[curRoom] = 0
					moves = append(moves, fmt.Sprintf("L%d-%s", ant, end))
					finished[ant] = true
					finishedCount++
					antPos[ant] = -1
				} else if roomOccupant[nextRoom] == 0 {
					// Move forward along path
					roomOccupant[curRoom] = 0
					roomOccupant[nextRoom] = ant
					antPos[ant] = curIdx + 1
					moves = append(moves, fmt.Sprintf("L%d-%s", ant, nextRoom))
				}
			}
		}

		if len(moves) > 0 {
			turns = append(turns, moves)
		}

		// Safety break
		if len(turns) > 10000 {
			break
		}
	}

	return turns
}
