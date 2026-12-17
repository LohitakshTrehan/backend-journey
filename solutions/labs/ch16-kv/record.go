package kv

import (
	"encoding/binary"
	"errors"
	"hash/crc32"
	"io"
)

// A record on disk, integers big-endian:
//
//	crc       4 bytes   CRC-32C of every byte after it
//	keyLen    4 bytes
//	valueLen  4 bytes
//	flags     1 byte    1 means a tombstone: the key was deleted
//	key       keyLen bytes
//	value     valueLen bytes
const headerSize = 13

const (
	flagTombstone = 1
	maxKeySize    = 1 << 16
	maxValueSize  = 1 << 24
)

// ErrCorrupt means a record's bytes are not what was written: a bad checksum, or a length that
// can't be right.
var ErrCorrupt = errors.New("kv: corrupt record")

var castagnoli = crc32.MakeTable(crc32.Castagnoli)

type record struct {
	key       string
	value     []byte
	tombstone bool
}

// encodeRecord returns the bytes of rec as they go on disk.
func encodeRecord(rec record) []byte {
	buf := make([]byte, headerSize+len(rec.key)+len(rec.value))
	binary.BigEndian.PutUint32(buf[4:8], uint32(len(rec.key)))
	binary.BigEndian.PutUint32(buf[8:12], uint32(len(rec.value)))
	if rec.tombstone {
		buf[12] = flagTombstone
	}
	copy(buf[headerSize:], rec.key)
	copy(buf[headerSize+len(rec.key):], rec.value)
	binary.BigEndian.PutUint32(buf[0:4], crc32.Checksum(buf[4:], castagnoli))
	return buf
}

// readRecord reads the record that starts at offset, and returns it with its size on disk.
//   - At the end of the data, it returns io.EOF.
//   - If the data ends in the middle of a record, it returns io.ErrUnexpectedEOF.
//   - If the checksum doesn't match, or a length is impossible, it returns ErrCorrupt.
//
// The last two are what a crash in the middle of a write leaves at the end of a file.
func readRecord(r io.ReaderAt, offset int64) (record, int64, error) {
	testHook("read") // lets a test pause a reader here, between finding a file and reading it
	var hdr [headerSize]byte
	n, err := r.ReadAt(hdr[:], offset)
	if n == 0 && err == io.EOF {
		return record{}, 0, io.EOF
	}
	if n < headerSize {
		if err == nil || err == io.EOF {
			err = io.ErrUnexpectedEOF
		}
		return record{}, 0, err
	}
	keyLen := binary.BigEndian.Uint32(hdr[4:8])
	valueLen := binary.BigEndian.Uint32(hdr[8:12])
	if keyLen > maxKeySize || valueLen > maxValueSize || hdr[12] > flagTombstone {
		return record{}, 0, ErrCorrupt
	}
	body := make([]byte, keyLen+valueLen)
	n, err = r.ReadAt(body, offset+headerSize)
	if n < len(body) {
		if err == nil || err == io.EOF {
			err = io.ErrUnexpectedEOF
		}
		return record{}, 0, err
	}
	sum := crc32.Update(crc32.Checksum(hdr[4:], castagnoli), castagnoli, body)
	if sum != binary.BigEndian.Uint32(hdr[0:4]) {
		return record{}, 0, ErrCorrupt
	}
	return record{
		key:       string(body[:keyLen]),
		value:     body[keyLen:],
		tombstone: hdr[12] == flagTombstone,
	}, headerSize + int64(len(body)), nil
}
