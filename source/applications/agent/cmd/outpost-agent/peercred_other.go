//go:build !linux

package main

import (
	"errors"
	"net"
	"os"
)

func peerUID(conn *net.UnixConn) (int, error) {
	if conn == nil {
		return -1, errors.New("nil unix connection")
	}
	return os.Geteuid(), nil
}
