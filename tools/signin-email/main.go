// Run from the repository root. The default check is offline and needs no credentials.
// For the supported Auth API, see https://supabase.com/docs/guides/auth/auth-email-templates.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"html/template"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

const (
	configURL  = "https://api.supabase.com/v1/projects/zeuvupohuhhmlwhcomnb/config/auth"
	confirm    = "mailer_templates_confirmation_content"
	magic      = "mailer_templates_magic_link_content"
	ready      = "renders a code and link"
	incomplete = "unfinished HTML"
	review     = "needs manual review"
)

// Parse succeeds for some partial HTML. The context checker runs at execution time.
// Use synthetic data only. Custom templates we cannot validate stay untouched.
func inspect(body string) string {
	t, err := template.New("email").Option("missingkey=error").Parse(body)
	if err != nil {
		return review
	}
	var buf bytes.Buffer
	sample := map[string]string{"Token": "070319", "ConfirmationURL": "https://example.test/verify?token=sample&type=email"}
	if err = t.Execute(&buf, sample); err != nil {
		var bad *template.Error
		if errors.As(err, &bad) && bad.ErrorCode == template.ErrEndContext {
			return incomplete
		}
		return review
	}
	if strings.Count(buf.String(), sample["Token"]) != 1 || strings.Count(buf.String(), `href="https://example.test/verify?token=sample&amp;type=email"`) != 1 {
		return review
	}
	return ready
}

type settings struct {
	Confirmation string `json:"mailer_templates_confirmation_content"`
	MagicLink    string `json:"mailer_templates_magic_link_content"`
	Length       int    `json:"mailer_otp_length"`
}

// Only allow these two body fields out of the process. Never echo management replies.
func request(c *http.Client, token string, patch map[string]string) (settings, error) {
	var result settings
	var body io.Reader
	method := http.MethodGet
	if patch != nil {
		data, err := json.Marshal(patch)
		if err != nil {
			return result, errors.New("unable to encode patch")
		}
		body = bytes.NewReader(data)
		method = http.MethodPatch
	}
	req, err := http.NewRequest(method, configURL, body)
	if err != nil {
		return result, errors.New("unable to prepare request")
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if patch != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.Do(req)
	if err != nil {
		return result, errors.New("management request failed")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return result, fmt.Errorf("management %s returned HTTP %d", method, resp.StatusCode)
	}
	if patch == nil {
		if err = json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&result); err != nil {
			return settings{}, errors.New("invalid Auth configuration response")
		}
	}
	return result, nil
}

func check(c *http.Client, token, body string, apply bool, log io.Writer) error {
	if token == "" || inspect(body) != ready {
		return errors.New("missing management access or invalid local email")
	}
	before, err := request(c, token, nil)
	if err != nil {
		return err
	}
	patch := make(map[string]string)
	needsReview := false
	after := before
	for _, item := range []struct {
		title, field string
		value        *string
	}{
		{"Confirm signup", confirm, &after.Confirmation},
		{"Magic Link", magic, &after.MagicLink},
	} {
		state := inspect(*item.value)
		fmt.Fprintf(log, "%s — %s\n", item.title, state)
		switch state {
		case incomplete:
			patch[item.field] = body
			*item.value = body
		case review:
			needsReview = true
		}
	}
	if before.Length != 6 {
		return errors.New("cannot verify six-digit email codes. Check the provider settings manually")
	}
	if needsReview {
		return errors.New("unsupported or missing template. Check both bodies manually")
	}
	if len(patch) == 0 {
		return nil
	}
	if !apply {
		return errors.New("unfinished HTML detected. No settings changed")
	}
	if _, err = request(c, token, patch); err != nil {
		return err
	}
	result, err := request(c, token, nil)
	if err != nil || result != after {
		return errors.New("could not verify the update. Recheck both templates before retrying")
	}
	fmt.Fprintf(log, "Verified %d corrected email template(s). No email was sent.\n", len(patch))
	return nil
}

func main() {
	remote := flag.Bool("remote", false, "read Vayad Auth settings with SUPABASE_ACCESS_TOKEN")
	apply := flag.Bool("apply", false, "with -remote and approval, replace only incomplete sign-in bodies and verify")
	flag.Parse()
	if flag.NArg() != 0 || (*apply && !*remote) {
		flag.Usage()
		os.Exit(2)
	}
	body, err := os.ReadFile("docs/vayad/email-templates/sign-in-code.html")
	if err != nil || inspect(string(body)) != ready {
		fmt.Fprintln(os.Stderr, "Run from the repository root with the checked sign-in template.")
		os.Exit(1)
	}
	fmt.Println("Local email —", ready)
	if !*remote {
		return
	}
	c := &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	if err := check(c, strings.TrimSpace(os.Getenv("SUPABASE_ACCESS_TOKEN")), string(body), *apply, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
