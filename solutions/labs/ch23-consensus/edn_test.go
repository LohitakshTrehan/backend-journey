package consensus

import (
	"fmt"
	"strconv"
	"strings"
	"unicode"
)

// parseEDN reads the subset of EDN, Clojure's data format, that Maelstrom writes to results.edn: maps,
// vectors, lists, sets, keywords, strings, numbers, booleans, nil, and tagged values such as
// #jepsen.history.Op{...}, which it reads as the value after the tag. A map becomes a map[string]any
// whose keys are written as in the file (":valid?", "0.5"); vectors, lists and sets become []any;
// numbers become float64.
func parseEDN(src string) (any, error) {
	p := &ednParser{src: src}
	v, err := p.value()
	if err != nil {
		return nil, err
	}
	p.space()
	if p.pos != len(p.src) {
		return nil, fmt.Errorf("edn: unexpected %q at offset %d", p.src[p.pos], p.pos)
	}
	return v, nil
}

type ednParser struct {
	src string
	pos int
}

func (p *ednParser) space() {
	for p.pos < len(p.src) {
		c := p.src[p.pos]
		switch {
		case c == ',' || unicode.IsSpace(rune(c)):
			p.pos++
		case c == ';':
			for p.pos < len(p.src) && p.src[p.pos] != '\n' {
				p.pos++
			}
		default:
			return
		}
	}
}

func (p *ednParser) value() (any, error) {
	p.space()
	if p.pos >= len(p.src) {
		return nil, fmt.Errorf("edn: unexpected end")
	}
	switch c := p.src[p.pos]; {
	case c == '{':
		p.pos++
		m := map[string]any{}
		for {
			p.space()
			if p.pos < len(p.src) && p.src[p.pos] == '}' {
				p.pos++
				return m, nil
			}
			start := p.pos
			if _, err := p.value(); err != nil {
				return nil, err
			}
			key := strings.TrimSpace(p.src[start:p.pos])
			v, err := p.value()
			if err != nil {
				return nil, err
			}
			m[key] = v
		}
	case c == '[' || c == '(' || (c == '#' && p.pos+1 < len(p.src) && p.src[p.pos+1] == '{'):
		end := map[byte]byte{'[': ']', '(': ')', '#': '}'}[c]
		if c == '#' {
			p.pos++
		}
		p.pos++
		var list []any
		for {
			p.space()
			if p.pos < len(p.src) && p.src[p.pos] == end {
				p.pos++
				return list, nil
			}
			v, err := p.value()
			if err != nil {
				return nil, err
			}
			list = append(list, v)
		}
	case c == '"':
		var b strings.Builder
		for p.pos++; p.pos < len(p.src); p.pos++ {
			switch p.src[p.pos] {
			case '\\':
				p.pos++
				if p.pos < len(p.src) {
					b.WriteByte(p.src[p.pos])
				}
			case '"':
				p.pos++
				return b.String(), nil
			default:
				b.WriteByte(p.src[p.pos])
			}
		}
		return nil, fmt.Errorf("edn: unterminated string")
	default:
		start := p.pos
		for p.pos < len(p.src) && !strings.ContainsRune("{}[](),; \t\r\n\"", rune(p.src[p.pos])) {
			p.pos++
		}
		tok := p.src[start:p.pos]
		if tok == "" {
			return nil, fmt.Errorf("edn: unexpected %q at offset %d", c, start)
		}
		if strings.HasPrefix(tok, "##") { // ##NaN or ##Inf, which are values
			return tok, nil
		}
		if strings.HasPrefix(tok, "#") { // a tag: the value that follows is what it tags
			return p.value()
		}
		switch tok {
		case "true":
			return true, nil
		case "false":
			return false, nil
		case "nil":
			return nil, nil
		}
		if num, den, ok := strings.Cut(tok, "/"); ok { // a Clojure ratio, such as 1/3
			n, err1 := strconv.ParseFloat(num, 64)
			d, err2 := strconv.ParseFloat(den, 64)
			if err1 == nil && err2 == nil && d != 0 {
				return n / d, nil
			}
		}
		if f, err := strconv.ParseFloat(strings.TrimRight(tok, "NM"), 64); err == nil {
			return f, nil
		}
		return tok, nil // a keyword or a symbol, kept as written
	}
}
