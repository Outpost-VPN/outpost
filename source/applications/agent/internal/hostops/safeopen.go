package hostops

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"time"

	"filippo.io/age"
)

func relWithinRoot(rootDir, fullPath string) (string, error) {
	cleanRoot := filepath.Clean(rootDir)
	cleanPath := filepath.Clean(fullPath)
	rel, err := filepath.Rel(cleanRoot, cleanPath)
	if err != nil || rel == "." || rel == ".." || filepath.IsAbs(rel) || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("path escapes allowed root: %s", fullPath)
	}
	return rel, nil
}

func randomHex(n int) (string, error) {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func lookupUserGroup(ownerUser, ownerGroup string) (int, int, error) {
	uid, gid := -1, -1
	var err error
	if ownerUser != "" {
		if ownerUser == "root" {
			uid = 0
		} else if uid, err = LookupUserUID(ownerUser); err != nil {
			return -1, -1, err
		}
	}
	if ownerGroup != "" {
		if ownerGroup == "root" {
			gid = 0
		} else if gid, err = LookupGroupGID(ownerGroup); err != nil {
			return -1, -1, err
		}
	}
	return uid, gid, nil
}

// CopyRegularBeneath opens srcPath strictly beneath rootDir without traversing
// any symlink component and copies its bounded contents to dstPath.
func CopyRegularBeneath(rootDir, srcPath, dstPath string, mode fs.FileMode) error {
	in, err := OpenRegularBeneath(rootDir, srcPath)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dstPath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	copied, err := io.Copy(out, io.LimitReader(in, maxCopiedFileBytes+1))
	if err != nil {
		_ = out.Close()
		_ = os.Remove(dstPath)
		return err
	}
	if copied > maxCopiedFileBytes {
		_ = out.Close()
		_ = os.Remove(dstPath)
		return fmt.Errorf("source exceeds maximum allowed size: %s", srcPath)
	}
	if err := out.Chmod(mode); err != nil {
		_ = out.Close()
		_ = os.Remove(dstPath)
		return err
	}
	return out.Close()
}

// DecryptAgeFileBeneath opens an encrypted age archive strictly beneath rootDir
// without traversing symlinks and decrypts it into dst.
func DecryptAgeFileBeneath(rootDir, src, dst, passphrase string) error {
	in, err := OpenRegularBeneath(rootDir, src)
	if err != nil {
		return err
	}
	defer in.Close()
	return decryptAgeReader(in, dst, passphrase)
}

func decryptAgeReader(in io.Reader, dst, passphrase string) error {
	identity, err := age.NewScryptIdentity(passphrase)
	if err != nil {
		return err
	}
	decrypted, err := age.Decrypt(in, identity)
	if err != nil {
		return errors.New("backup passphrase is incorrect or the archive is damaged")
	}
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	written, err := io.Copy(out, io.LimitReader(decrypted, maxBackupTotalBytes+1))
	if err != nil {
		_ = out.Close()
		_ = os.Remove(dst)
		return err
	}
	if written > maxBackupTotalBytes {
		_ = out.Close()
		_ = os.Remove(dst)
		return errors.New("decrypted backup exceeds maximum allowed size")
	}
	if err := out.Sync(); err != nil {
		_ = out.Close()
		_ = os.Remove(dst)
		return err
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(dst)
		return err
	}
	return nil
}

// writeEphemeralValidationTLS generates a short-lived self-signed certificate
// pair so unprivileged engine config validation never touches real TLS keys.
func writeEphemeralValidationTLS(dir string, uid, gid int) error {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if err != nil {
		return err
	}
	now := time.Now().UTC()
	tmpl := &x509.Certificate{
		SerialNumber: serial,
		Subject:      pkix.Name{CommonName: "outpost-validation.invalid"},
		DNSNames:     []string{"outpost-validation.invalid", "localhost"},
		NotBefore:    now.Add(-time.Hour),
		NotAfter:     now.Add(24 * time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	derCert, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		return err
	}
	derKey, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return err
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: derCert})
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: derKey})
	for name, data := range map[string][]byte{
		"fullchain.pem": certPEM,
		"privkey.pem":   keyPEM,
	} {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, data, 0400); err != nil {
			return err
		}
		if uid >= 0 && gid >= 0 && os.Geteuid() == 0 {
			if err := os.Chown(path, uid, gid); err != nil {
				return err
			}
		}
	}
	return nil
}
