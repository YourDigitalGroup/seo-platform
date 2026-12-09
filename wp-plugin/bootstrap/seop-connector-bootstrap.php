<?php
/**
 * SEO Platform connector bootstrap: drop-in for an existing agency plugin.
 *
 * Installs, activates and keeps current the "Your Digital Group SEO Connector"
 * plugin (seo-platform-connector) on every site the host plugin runs on. Once
 * active, the connector (1.17+) registers itself with the SEO Platform and
 * Search Console verification happens automatically. Nobody has to log in.
 *
 * How it runs
 *   - Once a day from WP-Cron, plus once on the first admin page load after the
 *     host plugin updates (throttled: at most once every 12 hours).
 *   - Reads a small manifest (version, zip URL, SHA-256) from the SEO Platform
 *     repo. If the connector is missing or older, it downloads the zip, checks
 *     the SHA-256, installs it (overwriting an older copy) and activates it.
 *   - If the connector is already current and active, it does nothing.
 *   - Respects DISALLOW_FILE_MODS. Never deactivates or deletes anything.
 *
 * Shipped inside Fortified 44i (2.5.0+), so it runs on every WordPress site
 * SiteVitals manages. The connector stays DORMANT (changes nothing on the
 * site) unless the site belongs to an SEO Platform client (connector 1.18+).
 *
 * Status (for debugging): option "seop_boot_status" holds the last result.
 */
if (!defined('ABSPATH')) exit;
if (defined('SEOP_BOOTSTRAP_LOADED')) return;
define('SEOP_BOOTSTRAP_LOADED', '1.0.0');

if (!defined('SEOP_BOOT_MANIFEST')) {
    define('SEOP_BOOT_MANIFEST', 'https://raw.githubusercontent.com/YourDigitalGroup/seo-platform/main/wp-plugin/connector-latest.json');
}

add_action('seop_boot_check', 'seop_boot_safe_run');
// Fortified runs on every site: nothing in here may ever take a site down.
function seop_boot_safe_run() {
    try { return seop_boot_run(); }
    catch (\Throwable $e) { return seop_boot_status('error: ' . substr($e->getMessage(), 0, 200)); }
}
add_action('init', function () {
    if (!wp_next_scheduled('seop_boot_check')) {
        wp_schedule_event(time() + 5 * MINUTE_IN_SECONDS, 'daily', 'seop_boot_check');
    }
});
add_action('admin_init', function () {
    if (wp_doing_ajax() || get_transient('seop_boot_throttle')) return;
    set_transient('seop_boot_throttle', 1, 12 * HOUR_IN_SECONDS);
    seop_boot_safe_run();
});

function seop_boot_status($msg) {
    update_option('seop_boot_status', gmdate('c') . ' ' . $msg, false);
    return $msg;
}

function seop_boot_run() {
    if (defined('DISALLOW_FILE_MODS') && DISALLOW_FILE_MODS) return seop_boot_status('skipped: DISALLOW_FILE_MODS is on');

    $r = wp_remote_get(SEOP_BOOT_MANIFEST, ['timeout' => 15]);
    if (is_wp_error($r) || (int) wp_remote_retrieve_response_code($r) !== 200) {
        return seop_boot_status('manifest unavailable: ' . (is_wp_error($r) ? $r->get_error_message() : 'HTTP ' . wp_remote_retrieve_response_code($r)));
    }
    $m = json_decode((string) wp_remote_retrieve_body($r), true);
    $file = is_array($m) ? (string) ($m['plugin'] ?? '') : '';
    $want = is_array($m) ? (string) ($m['version'] ?? '') : '';
    $zip = is_array($m) ? (string) ($m['zip'] ?? '') : '';
    $sha = is_array($m) ? strtolower((string) ($m['sha256'] ?? '')) : '';
    if ($file !== 'seo-platform-connector/seo-platform-connector.php' || !preg_match('/^\d+\.\d+\.\d+$/', $want)
        || stripos($zip, 'https://') !== 0 || !preg_match('/^[0-9a-f]{64}$/', $sha)) {
        return seop_boot_status('manifest malformed');
    }

    require_once ABSPATH . 'wp-admin/includes/plugin.php';
    $all = get_plugins();
    $have = isset($all[$file]) ? (string) ($all[$file]['Version'] ?? '') : '';

    if ($have === '' || version_compare($have, $want, '<')) {
        require_once ABSPATH . 'wp-admin/includes/file.php';
        require_once ABSPATH . 'wp-admin/includes/misc.php';
        require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';

        $tmp = download_url($zip, 60);
        if (is_wp_error($tmp)) return seop_boot_status('download failed: ' . $tmp->get_error_message());
        if (!hash_equals($sha, (string) hash_file('sha256', $tmp))) {
            @unlink($tmp);
            return seop_boot_status('download rejected: SHA-256 mismatch');
        }
        if (!WP_Filesystem()) {
            @unlink($tmp);
            return seop_boot_status('install skipped: WordPress needs FTP credentials to write plugins on this host');
        }
        $up = new Plugin_Upgrader(new Automatic_Upgrader_Skin());
        $ok = $up->install($tmp, ['overwrite_package' => true, 'clear_update_cache' => true]);
        @unlink($tmp);
        if (is_wp_error($ok) || !$ok) {
            return seop_boot_status('install failed: ' . (is_wp_error($ok) ? $ok->get_error_message() : 'unknown error'));
        }
        wp_clean_plugins_cache();
    }

    if (!is_plugin_active($file)) {
        $act = activate_plugin($file);
        if (is_wp_error($act)) return seop_boot_status('activate failed: ' . $act->get_error_message());
        return seop_boot_status("installed/activated connector $want");
    }
    return seop_boot_status($have === $want ? "connector $want already current" : "updated connector to $want");
}
