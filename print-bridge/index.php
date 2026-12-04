<?php
declare(strict_types=1);
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedOrigins = ['https://ss-cobranca.vercel.app'];
if (in_array($origin, $allowedOrigins, true)) {
  header('Access-Control-Allow-Origin: ' . $origin);
  header('Vary: Origin');
  header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
  header('Access-Control-Allow-Headers: Authorization, Content-Type');
  header('Access-Control-Max-Age: 600');
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if ($method === 'OPTIONS') {
  if (!in_array($origin, $allowedOrigins, true)) {
    http_response_code(403);
    exit;
  }
  http_response_code(204);
  exit;
}
$jobsDir = rtrim((string)(getenv('PRINT_JOBS_DIR') ?: '/var/lib/ss-cobrancas-print/jobs'), '/');

function jsonResponse(int $status, array $data): never {
  http_response_code($status);
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
  exit;
}

if ($path === '/' || $path === '/health') {
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode(['ok' => true, 'service' => 'SS Cobranças Print Bridge']);
  exit;
}

if ($method === 'POST' && $path === '/upload') {
  $supabaseUrl = rtrim((string)getenv('SUPABASE_URL'), '/');
  $anonKey = (string)getenv('SUPABASE_ANON_KEY');
  $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
  if (!$supabaseUrl || !$anonKey || !preg_match('/^Bearer\s+(.+)$/i', $auth, $m)) {
    jsonResponse(401, ['error' => 'Sessão não autenticada.']);
  }

  $jwt = $m[1];
  $ch = curl_init($supabaseUrl . '/auth/v1/user');
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['apikey: ' . $anonKey, 'Authorization: Bearer ' . $jwt],
    CURLOPT_TIMEOUT => 12
  ]);
  $userBody = curl_exec($ch);
  $userCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  curl_close($ch);
  $user = json_decode((string)$userBody, true);
  if ($userCode !== 200 || empty($user['id'])) {
    jsonResponse(401, ['error' => 'Sessão Supabase inválida ou expirada.']);
  }

  $contentType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
  if ($contentType === 'multipart/form-data') {
    $upload = $_FILES['receipt'] ?? null;
    if (!is_array($upload) || ($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK ||
        empty($upload['tmp_name']) || !is_uploaded_file($upload['tmp_name'])) {
      error_log('PRINT_UPLOAD multipart_failure content_length=' . ($_SERVER['CONTENT_LENGTH'] ?? 'na') .
        ' post_max=' . ini_get('post_max_size') . ' upload_max=' . ini_get('upload_max_filesize') .
        ' files=' . json_encode(array_map(static fn($f) => ['error'=>$f['error'] ?? null,'size'=>$f['size'] ?? null], $_FILES)));
      jsonResponse(400, ['error' => 'O envio multipart não recebeu o arquivo do recibo.', 'upload_error' => $upload['error'] ?? UPLOAD_ERR_NO_FILE, 'content_length' => (int)($_SERVER['CONTENT_LENGTH'] ?? 0), 'post_max_size' => ini_get('post_max_size'), 'upload_max_filesize' => ini_get('upload_max_filesize')]);
    }
    $png = file_get_contents($upload['tmp_name']);
  } elseif ($contentType === 'image/png') {
    $png = file_get_contents('php://input');
  } else {
    jsonResponse(415, ['error' => 'Formato de envio não suportado.', 'content_type' => $contentType]);
  }
  $pngLength = is_string($png) ? strlen($png) : 0;
  $pngSignatureOk = $pngLength >= 8 && substr($png, 0, 8) === hex2bin('89504e470d0a1a0a');
  if (!is_string($png) || $pngLength < 8 || $pngLength > 20 * 1024 * 1024) {
    error_log('PRINT_UPLOAD invalid_length bytes=' . $pngLength . ' content_type=' . $contentType . ' content_length=' . ($_SERVER['CONTENT_LENGTH'] ?? 'na'));
    jsonResponse(400, ['error' => 'Imagem vazia ou acima de 20 MB.', 'received_bytes' => $pngLength, 'content_type' => $contentType, 'content_length' => (int)($_SERVER['CONTENT_LENGTH'] ?? 0)]);
  }
  if (!$pngSignatureOk || @getimagesizefromstring($png) === false) {
    jsonResponse(415, ['error' => 'O arquivo recebido não é uma imagem PNG válida.', 'received_bytes' => $pngLength, 'first_bytes_hex' => bin2hex(substr($png, 0, 12))]);
  }

  if (!is_dir($jobsDir) && !@mkdir($jobsDir, 0700, true) && !is_dir($jobsDir)) {
    jsonResponse(503, ['error' => 'Não foi possível preparar o armazenamento temporário.']);
  }
  if (!is_writable($jobsDir)) jsonResponse(503, ['error' => 'Armazenamento temporário indisponível.']);

  $id = bin2hex(random_bytes(20));
  $token = bin2hex(random_bytes(24));
  $record = ['owner' => $user['id'], 'token_hash' => hash('sha256', $token), 'expires' => time() + 900];
  if (file_put_contents($jobsDir . '/' . $id . '.png', $png, LOCK_EX) === false ||
      file_put_contents($jobsDir . '/' . $id . '.json', json_encode($record), LOCK_EX) === false) {
    @unlink($jobsDir . '/' . $id . '.png');
    @unlink($jobsDir . '/' . $id . '.json');
    jsonResponse(500, ['error' => 'Não foi possível salvar o recibo temporário.']);
  }

  foreach (glob($jobsDir . '/*.json') ?: [] as $metaFile) {
    $meta = json_decode((string)@file_get_contents($metaFile), true);
    if (!$meta || ($meta['expires'] ?? 0) < time()) {
      $base = substr($metaFile, 0, -5);
      @unlink($metaFile);
      @unlink($base . '.png');
    }
  }

  $baseUrl = rtrim((string)getenv('PUBLIC_BASE_URL'), '/');
  if (!$baseUrl) $baseUrl = 'https://' . ($_SERVER['HTTP_HOST'] ?? '');
  jsonResponse(200, ['url' => $baseUrl . '/image/' . $id . '?token=' . $token, 'expires_in' => 900]);
}

if ($method === 'GET' && preg_match('#^/image/([a-f0-9]{40})$#', $path, $m)) {
  $id = $m[1];
  $metaPath = $jobsDir . '/' . $id . '.json';
  $pngPath = $jobsDir . '/' . $id . '.png';
  $meta = is_file($metaPath) ? json_decode((string)file_get_contents($metaPath), true) : null;
  $token = (string)($_GET['token'] ?? '');
  if (!$meta || ($meta['expires'] ?? 0) < time() ||
      !hash_equals((string)($meta['token_hash'] ?? ''), hash('sha256', $token)) ||
      !is_file($pngPath)) {
    http_response_code(404);
    exit;
  }
  header('Content-Type: image/png');
  header('Content-Length: ' . filesize($pngPath));
  header('Cache-Control: private, max-age=60');
  readfile($pngPath);
  exit;
}

jsonResponse(404, ['error' => 'Rota não encontrada.']);
