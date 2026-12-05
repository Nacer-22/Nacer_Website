<?php
declare(strict_types=1);

/*
 * Same-origin API relay for HAX_NON_ROOT.
 * Only the four public client endpoints are allowed; this is not an open proxy.
 */
header('Cache-Control: no-store, no-cache, must-revalidate');
header('X-Content-Type-Options: nosniff');

// This secret lives in a separate, untracked file on the hosting account.
$HAX_SITE_PROXY_SECRET = '';
$secretFile = __DIR__ . '/hax-proxy-config.php';
if (is_file($secretFile)) {
    require_once $secretFile;
}
if (!is_string($HAX_SITE_PROXY_SECRET)) {
    $HAX_SITE_PROXY_SECRET = '';
}

// Stable first-party visitor cookie; no browser fingerprinting is used.
$visitorId = (string)($_COOKIE['hax_site_visitor'] ?? '');
if (!preg_match('/^[A-Za-z0-9_-]{16,128}$/', $visitorId)) {
    $visitorId = bin2hex(random_bytes(24));
    setcookie('hax_site_visitor', $visitorId, [
        'expires' => time() + 90 * 86400,
        'path' => '/',
        'secure' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'),
        'httponly' => true,
        'samesite' => 'Lax'
    ]);
}
$clientIp = (string)($_SERVER['REMOTE_ADDR'] ?? '');
if (!filter_var($clientIp, FILTER_VALIDATE_IP)) {
    $clientIp = '';
}


$path = (string)($_GET['path'] ?? '');
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

$allowed = [
    'GET' => ['/health', '/api/public/maintenance', '/api/public/site/visit', '/api/public/site/access-check'],
    'POST' => ['/api/check', '/api/verify', '/api/push/vapid-public-key', '/api/push/subscribe', '/api/push/unsubscribe'],
];

if (!isset($allowed[$method]) || !in_array($path, $allowed[$method], true)) {
    http_response_code(404);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Not found'], JSON_UNESCAPED_UNICODE);
    exit;
}

if (!function_exists('curl_init')) {
    http_response_code(503);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'cURL is not enabled on this hosting account'], JSON_UNESCAPED_UNICODE);
    exit;
}

$body = '';
if ($method === 'POST') {
    $body = file_get_contents('php://input') ?: '';
    if (strlen($body) > 20480) {
        http_response_code(413);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => 'Request too large'], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

$upstream = 'https://haxreseller-production.up.railway.app' . $path;
$ch = curl_init($upstream);
$options = [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT => 22,
    CURLOPT_SSL_VERIFYPEER => true,
    CURLOPT_SSL_VERIFYHOST => 2,
    CURLOPT_HTTPHEADER => array_values(array_filter([
        'Accept: application/json',
        'Content-Type: application/json',
        $HAX_SITE_PROXY_SECRET !== '' ? 'X-Hax-Proxy-Secret: ' . $HAX_SITE_PROXY_SECRET : null,
        $clientIp !== '' ? 'X-Hax-Client-IP: ' . $clientIp : null,
        'X-Hax-Visitor-ID: ' . $visitorId,
        'X-Hax-Site-Path: ' . substr((string)($_SERVER['REQUEST_URI'] ?? '/'), 0, 300),
        'X-Hax-Client-UA: ' . substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 240),
        'X-Hax-Client-Platform: ' . substr((string)($_SERVER['HTTP_SEC_CH_UA_PLATFORM'] ?? ''), 0, 60),
        'X-Hax-Client-Model: ' . substr((string)($_SERVER['HTTP_SEC_CH_UA_MODEL'] ?? ''), 0, 80),
        'X-Hax-Page: ' . substr((string)($_SERVER['HTTP_REFERER'] ?? '/'), 0, 300)
    ], static fn($value) => $value !== null)),
    CURLOPT_CUSTOMREQUEST => $method,
];

if ($method === 'POST') {
    $options[CURLOPT_POSTFIELDS] = $body;
}
curl_setopt_array($ch, $options);

$response = curl_exec($ch);
$status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
$contentType = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
$error = curl_error($ch);
curl_close($ch);

if ($response === false || $status < 100) {
    http_response_code(502);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode([
        'error' => 'تعذر على خادم الموقع الاتصال بخادم التحقق.',
        'detail' => $error ?: 'Upstream connection failed'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

http_response_code($status);
header('Content-Type: ' . ($contentType ?: 'application/json; charset=utf-8'));
echo $response;
