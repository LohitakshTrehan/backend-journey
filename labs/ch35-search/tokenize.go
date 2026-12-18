package search

import (
	"strings"
	"unicode"
)

// A Token is one word of a text and its position: the first word is at 0, the next at 1, and so on.
type Token struct {
	Term string
	Pos  int
}

// Tokenize splits text into lowercase words, numbered in order. A word is a run of letters and
// digits. An apostrophe between two letters joins them, so "don't" is "dont" and "Ada's" is
// "adas". Every other character separates words. Nothing is stemmed and no word is dropped: "runs"
// and "run" are different terms, and "the" is a term like any other.
func Tokenize(text string) []Token {
	var tokens []Token
	var word strings.Builder
	runes := []rune(text)
	flush := func() {
		if word.Len() > 0 {
			tokens = append(tokens, Token{Term: word.String(), Pos: len(tokens)})
			word.Reset()
		}
	}
	for i, r := range runes {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			word.WriteRune(unicode.ToLower(r))
		case (r == '\'' || r == '\u2019') && word.Len() > 0 && i+1 < len(runes) && unicode.IsLetter(runes[i+1]):
			// an apostrophe inside a word: skip it, and keep the word going
		default:
			flush()
		}
	}
	flush()
	return tokens
}

// Terms returns just the words of a text, in order, repeats included.
func Terms(text string) []string {
	tokens := Tokenize(text)
	terms := make([]string, len(tokens))
	for i, t := range tokens {
		terms[i] = t.Term
	}
	return terms
}
