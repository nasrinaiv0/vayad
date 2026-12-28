package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
)

const good = "<p>{{ .Token }}</p><a href=\"{{ .ConfirmationURL }}\">Continue</a>"
const cut = good + "<div style"

func TestPublishedBody(t *testing.T) {
	html, err := os.ReadFile("../../docs/vayad/email-templates/sign-in-code.html")
	if err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{"{{ .Token }}", "{{ .ConfirmationURL }}"} {
		if bytes.Count(html, []byte(field)) != 1 {
			t.Error("Use each sign-in value only once, outside comments.")
		}
	}
	if inspect(string(html)) != ready {
		t.Fatal("Template did not produce one code and one safe link.")
	}
	const logo = `src="https://vayad.nasrinai.com/logo/vayad-icon-128.png"`
	if bytes.Count(html, []byte(logo)) != 1 || bytes.Count(html, []byte("src=")) != 1 ||
		!bytes.Contains(html, []byte(">Vayad</")) {
		t.Fatal("Use Vayad's static PNG once and retain the name when images are disabled.")
	}
}

func TestRenderBeforeAccepting(t *testing.T) {
	for body, want := range map[string]string{
		good: ready, cut: incomplete, "<p>{{ .Token }}</p>": review,
		"<!-- {{ .Token }} -->": review, "": review, good + good: review, "{{": review,
		"<p>{{ .Token }}</p><a href=\"javascript:{{ .ConfirmationURL }}\">Test</a>": review,
	} {
		if got := inspect(body); got != want {
			t.Errorf("inspect = %q, want %q", got, want)
		}
	}
}

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestOnlyIncompleteBodiesCanBeRepaired(t *testing.T) {
	for _, tc := range []struct {
		title            string
		first, returning string
		apply, stale     bool
		requests         string
		success          bool
	}{
		{"working custom email", good, good, true, false, "GET", true},
		{"dry run", cut, cut, false, false, "GET", false},
		{"malformed confirmation", cut, good, true, false, "GET PATCH GET", true},
		{"malformed magic link", good, cut, true, false, "GET PATCH GET", true},
		{"both malformed", cut, cut, true, false, "GET PATCH GET", true},
		{"readback mismatch", cut, good, true, true, "GET PATCH GET", false},
		{"unknown customization", "{{ if }}", good, true, false, "GET", false},
	} {
		t.Run(tc.title, func(t *testing.T) {
			sent := []string{}
			cfg := map[string]any{confirm: tc.first, magic: tc.returning, "smtp_pass": "private-value", "mailer_otp_length": 6}
			client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
				if r.URL.String() != configURL || r.Header.Get("Authorization") != "Bearer fixture" {
					t.Fatal("Wrong API destination or authorization")
				}
				sent = append(sent, r.Method)
				if r.Method == "PATCH" {
					var change map[string]string
					if err := json.NewDecoder(r.Body).Decode(&change); err != nil || len(change) == 0 {
						t.Fatal("Unexpected configuration update")
					}
					for key, value := range change {
						if (key != confirm && key != magic) || cfg[key] != cut || value != good {
							t.Fatal("Must only update the incomplete body")
						}
						if !tc.stale {
							cfg[key] = value
						}
					}
				}
				b, _ := json.Marshal(cfg)
				return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(b))}, nil
			})}
			var logs bytes.Buffer
			err := check(client, "fixture", good, tc.apply, &logs)
			if !strings.Contains(logs.String(), "Confirm signup") || !strings.Contains(logs.String(), "Magic Link") {
				t.Error("Both templates need their own result")
			}
			if (err == nil) != tc.success || strings.Join(sent, " ") != tc.requests {
				t.Errorf("result %v, calls %v", err, sent)
			}
			if strings.Contains(logs.String(), "private-value") || strings.Contains(logs.String(), "fixture") || strings.Contains(logs.String(), ".Token") {
				t.Fatal("Private configuration appeared in the output")
			}
		})
	}
}

func TestDestinationErrorsStayPrivate(t *testing.T) {
	for _, status := range []int{200, 302, 401, 500} {
		client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
			if r.Method != "GET" {
				t.Fatal("Can never update after a failed read")
			}
			return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader("private-value"))}, nil
		})}
		var logs bytes.Buffer
		err := check(client, "fixture", good, true, &logs)
		if err == nil || strings.Contains(err.Error()+logs.String(), "private-value") {
			t.Fatal("Failed closed check or leaked response")
		}
	}
}

func TestNoLengthChangeOrCredentialFallback(t *testing.T) {
	for _, length := range []int{0, 8} {
		calls := 0
		c := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
			calls++
			if r.Method != "GET" {
				t.Fatal("Unexpected write")
			}
			body, _ := json.Marshal(settings{Confirmation: cut, MagicLink: cut, Length: length})
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(body))}, nil
		})}
		if check(c, "", good, true, io.Discard) == nil || calls != 0 {
			t.Fatal("Unexpected credential fallback")
		}
		if check(c, "fixture", good, true, io.Discard) == nil || calls != 1 {
			t.Fatal("Did not reject incompatible OTP length")
		}
	}
}
