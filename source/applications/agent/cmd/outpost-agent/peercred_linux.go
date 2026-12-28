//go:build linux

package main

import (
	"errors"
	"fmt"
	"net"
	"syscall"
)

func peerUID(conn *net.UnixConn) (int, error) {
	if conn == nil {
		return -1, errors.New("nil unix connection")
	}
	raw, err := conn.SyscallConn()
	if err != nil {
		return -1, err
	}
	var cred *syscall.Ucred
	var credErr error
	if err := raw.Control(func(fd uintptr) {
		cred, credErr = syscall.GetsockoptUcred(int(fd), syscall.SOL_SOCKET, syscall.SO_PEERCRED)
	}); err != nil {
		return -1, err
	}
	if credErr != nil {
		return -1, fmt.Errorf("getsockopt SO_PEERCRED: %w", credErr)
	}
	if cred == nil {
		return -1, errors.New("empty peer credentials")
	}
	uid := int(cred.Uid)
	if uid < 0 {
		return -1, errors.New("invalid peer uid")
	}
	return uid, nil
}
