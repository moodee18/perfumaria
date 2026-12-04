<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: strict-origin-when-cross-origin');

$dataDir = __DIR__ . '/private_data';
if (!is_dir($dataDir)) {
    @mkdir($dataDir, 0750, true);
}
$dbPath = $dataDir . '/perfumaria.sqlite';

try {
    $pdo = new PDO('sqlite:' . $dbPath, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON;');
    $pdo->exec('PRAGMA journal_mode = WAL;');
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['error' => 'No se pudo conectar a la base de datos.']);
    exit;
}

initSchemaAndSeed($pdo);

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$route = trim((string)($_GET['route'] ?? ''), '/');
$rawBody = file_get_contents('php://input') ?: '';
$body = json_decode($rawBody, true);
if (!is_array($body)) $body = [];

function jsonOut(array $data, int $status = 200): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function uid(): string {
    return bin2hex(random_bytes(12));
}

function nowIso(): string {
    return gmdate('Y-m-d\TH:i:s\Z');
}

function createInternalEan13(int $seq): string {
    $payload = '2' . str_pad((string)$seq, 11, '0', STR_PAD_LEFT);
    $sum = 0;
    for ($i = 0; $i < 12; $i++) {
        $sum += ((int)$payload[$i]) * ($i % 2 === 0 ? 1 : 3);
    }
    $check = (10 - ($sum % 10)) % 10;
    return $payload . $check;
}

function currentUser(PDO $pdo): ?array {
    $token = $_COOKIE['perfumaria_session'] ?? '';
    if ($token === '') return null;
    $hash = hash('sha256', $token);
    $st = $pdo->prepare('SELECT s.id AS sid, s.expiresAt, u.id, u.email, u.name, u.role, u.disabled FROM UserSession s JOIN User u ON u.id = s.userId WHERE s.tokenHash = ? AND s.revokedAt IS NULL LIMIT 1');
    $st->execute([$hash]);
    $row = $st->fetch();
    if (!$row || (int)$row['disabled'] === 1 || $row['expiresAt'] <= nowIso()) return null;
    return ['id' => $row['id'], 'email' => $row['email'], 'name' => $row['name'], 'role' => $row['role']];
}

function requireAuth(PDO $pdo, array $roles = []): array {
    $u = currentUser($pdo);
    if (!$u) jsonOut(['error' => 'Inicia sesión para continuar.'], 401);
    if ($roles && !in_array($u['role'], $roles, true)) jsonOut(['error' => 'No tienes permiso para esta acción.'], 403);
    return $u;
}

function addAudit(PDO $pdo, ?string $actorId, string $action, string $entityType, ?string $entityId, array $details): void {
    $st = $pdo->prepare('INSERT INTO AuditEvent (id, actorId, action, entityType, entityId, details, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)');
    $st->execute([uid(), $actorId, $action, $entityType, $entityId, json_encode($details, JSON_UNESCAPED_UNICODE), nowIso()]);
}

function nextSeq(PDO $pdo, string $name): int {
    $pdo->prepare('UPDATE AppSequence SET val = val + 1 WHERE name = ?')->execute([$name]);
    $st = $pdo->prepare('SELECT val FROM AppSequence WHERE name = ?');
    $st->execute([$name]);
    return (int)$st->fetchColumn();
}

// ============================================================================
// RUTAS API
// ============================================================================

if ($route === 'health' && $method === 'GET') {
    jsonOut(['status' => 'ok', 'engine' => 'Perfu María Production API (PHP + SQLite)']);
}

if ($route === 'auth/me' && $method === 'GET') {
    jsonOut(['user' => currentUser($pdo)]);
}

if ($route === 'auth/login' && $method === 'POST') {
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $pass = (string)($body['password'] ?? '');
    $st = $pdo->prepare('SELECT * FROM User WHERE lower(email) = ? LIMIT 1');
    $st->execute([$email]);
    $u = $st->fetch();
    if (!$u || (int)$u['disabled'] === 1 || !password_verify($pass, (string)$u['passwordHash'])) {
        $pdo->prepare('INSERT INTO SecurityEvent (id, eventType, email, ipAddress, createdAt) VALUES (?, ?, ?, ?, ?)')
            ->execute([uid(), 'LOGIN_FAILED', $email, $_SERVER['REMOTE_ADDR'] ?? '', nowIso()]);
        jsonOut(['error' => 'Correo o contraseña incorrectos.'], 401);
    }
    $rawToken = bin2hex(random_bytes(32));
    $exp = gmdate('Y-m-d\TH:i:s\Z', time() + 8 * 3600);
    $pdo->prepare('INSERT INTO UserSession (id, userId, tokenHash, ipAddress, expiresAt, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
        ->execute([uid(), $u['id'], hash('sha256', $rawToken), $_SERVER['REMOTE_ADDR'] ?? '', $exp, nowIso()]);
    $pdo->prepare('INSERT INTO SecurityEvent (id, eventType, email, actorId, ipAddress, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
        ->execute([uid(), 'LOGIN_SUCCESS', $email, $u['id'], $_SERVER['REMOTE_ADDR'] ?? '', nowIso()]);

    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    setcookie('perfumaria_session', $rawToken, [
        'expires' => time() + 8 * 3600,
        'path' => '/',
        'httponly' => true,
        'secure' => $isHttps,
        'samesite' => 'Strict',
    ]);
    jsonOut(['user' => ['id' => $u['id'], 'name' => $u['name'], 'email' => $u['email'], 'role' => $u['role']]]);
}

if ($route === 'auth/logout' && $method === 'POST') {
    $token = $_COOKIE['perfumaria_session'] ?? '';
    if ($token !== '') {
        $pdo->prepare('UPDATE UserSession SET revokedAt = ? WHERE tokenHash = ?')->execute([nowIso(), hash('sha256', $token)]);
    }
    setcookie('perfumaria_session', '', ['expires' => time() - 3600, 'path' => '/']);
    jsonOut(['ok' => true]);
}

if ($route === 'admin/staff' && $method === 'GET') {
    requireAuth($pdo, ['ADMIN']);
    $users = $pdo->query('SELECT id, name, email, role, disabled, createdAt FROM User ORDER BY createdAt ASC')->fetchAll();
    foreach ($users as &$u) { $u['disabled'] = (bool)$u['disabled']; }
    jsonOut(['users' => $users]);
}

if (preg_match('#^admin/staff/([^/]+)$#', $route, $m) && $method === 'PUT') {
    $actor = requireAuth($pdo, ['ADMIN']);
    $targetId = $m[1];
    $role = (string)($body['role'] ?? 'CASHIER');
    $disabled = !empty($body['disabled']) ? 1 : 0;
    if ($targetId === $actor['id'] && $disabled === 1) {
        jsonOut(['error' => 'No puedes desactivar tu propia cuenta de administrador.'], 409);
    }
    if (!empty($body['name']) && !empty($body['email'])) {
        $pdo->prepare('UPDATE User SET name = ?, email = ?, role = ?, disabled = ? WHERE id = ?')
            ->execute([trim((string)$body['name']), strtolower(trim((string)$body['email'])), $role, $disabled, $targetId]);
    } else {
        $pdo->prepare('UPDATE User SET role = ?, disabled = ? WHERE id = ?')->execute([$role, $disabled, $targetId]);
    }
    if (!empty($body['password'])) {
        $pw = (string)$body['password'];
        if (strlen($pw) < 8 || strlen($pw) > 12) jsonOut(['error' => 'La contraseña debe tener entre 8 y 12 caracteres.'], 400);
        $pdo->prepare('UPDATE User SET passwordHash = ? WHERE id = ?')->execute([password_hash($pw, PASSWORD_BCRYPT), $targetId]);
    }
    addAudit($pdo, $actor['id'], 'staff.updated', 'User', $targetId, ['actorName' => $actor['name'], 'role' => $role, 'disabled' => (bool)$disabled]);
    jsonOut(['ok' => true]);
}

if (preg_match('#^admin/staff/([^/]+)$#', $route, $m) && $method === 'DELETE') {
    $actor = requireAuth($pdo, ['ADMIN']);
    $targetId = $m[1];
    if ($targetId === $actor['id']) {
        jsonOut(['error' => 'No puedes eliminar tu propia cuenta de administrador.'], 409);
    }
    $pdo->prepare('DELETE FROM UserSession WHERE userId = ?')->execute([$targetId]);
    try {
        $pdo->prepare('DELETE FROM User WHERE id = ?')->execute([$targetId]);
        addAudit($pdo, $actor['id'], 'staff.deleted', 'User', $targetId, ['actorName' => $actor['name']]);
        jsonOut(['ok' => true, 'deleted' => true]);
    } catch (Throwable) {
        $pdo->prepare('UPDATE User SET disabled = 1 WHERE id = ?')->execute([$targetId]);
        addAudit($pdo, $actor['id'], 'staff.disabled_instead_of_delete', 'User', $targetId, ['actorName' => $actor['name']]);
        jsonOut(['ok' => true, 'deleted' => false, 'message' => 'El usuario tiene historial y fue desactivado para conservar la auditoría.']);
    }
}

if ($route === 'admin/staff' && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN']);
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $name = trim((string)($body['name'] ?? ''));
    $pass = (string)($body['password'] ?? '');
    $role = (string)($body['role'] ?? 'CASHIER');
    if (strlen($pass) < 8 || strlen($pass) > 12) jsonOut(['error' => 'La contraseña debe tener entre 8 y 12 caracteres.'], 400);
    $id = uid();
    try {
        $pdo->prepare('INSERT INTO User (id, email, name, passwordHash, role, disabled, createdAt) VALUES (?, ?, ?, ?, ?, 0, ?)')
            ->execute([$id, $email, $name, password_hash($pass, PASSWORD_BCRYPT), $role, nowIso()]);
    } catch (Throwable) {
        jsonOut(['error' => 'Ya existe un usuario con ese correo.'], 409);
    }
    addAudit($pdo, $actor['id'], 'staff.created', 'User', $id, ['email' => $email, 'role' => $role]);
    jsonOut(['user' => ['id' => $id, 'name' => $name, 'email' => $email, 'role' => $role]], 201);
}

if ($route === 'security/events' && $method === 'GET') {
    requireAuth($pdo, ['ADMIN', 'AUDITOR']);
    $sec = $pdo->query('SELECT * FROM SecurityEvent ORDER BY createdAt DESC LIMIT 50')->fetchAll();
    $aud = $pdo->query('SELECT * FROM AuditEvent ORDER BY createdAt DESC LIMIT 50')->fetchAll();
    jsonOut(['securityEvents' => $sec, 'auditEvents' => $aud]);
}

if ($route === 'store/products' && $method === 'GET') {
    $rows = $pdo->query('SELECT * FROM Product WHERE active = 1 ORDER BY name ASC')->fetchAll();
    jsonOut(['products' => array_map('castProduct', $rows)]);
}

if ($route === 'pos/catalog' && $method === 'GET') {
    requireAuth($pdo);
    $prods = $pdo->query('SELECT * FROM Product WHERE active = 1 ORDER BY name ASC')->fetchAll();
    $formulas = $pdo->query('SELECT * FROM ProductFormula WHERE active = 1')->fetchAll();
    $mats = $pdo->query('SELECT * FROM RawMaterial WHERE active = 1')->fetchAll();
    $matMap = [];
    foreach ($mats as $m) $matMap[$m['id']] = castMaterial($m);

    $fByProd = [];
    foreach ($formulas as $f) {
        $f['essenceGrams'] = (float)$f['essenceGrams'];
        $f['perfumolGrams'] = (float)$f['perfumolGrams'];
        $f['baseVolumeMl'] = (int)$f['baseVolumeMl'];
        $f['essenceMaterial'] = $matMap[$f['essenceMaterialId']] ?? null;
        $f['perfumolMaterial'] = $matMap[$f['perfumolMaterialId']] ?? null;
        $f['containerMaterial'] = $f['containerMaterialId'] ? ($matMap[$f['containerMaterialId']] ?? null) : null;
        $fByProd[$f['productId']][] = $f;
    }
    $out = [];
    foreach ($prods as $p) {
        $cp = castProduct($p);
        $cp['formulas'] = $fByProd[$p['id']] ?? [];
        $out[] = $cp;
    }
    $reg = $pdo->query('SELECT r.*, u.name AS openedByName FROM CashRegister r LEFT JOIN User u ON u.id = r.openedById WHERE r.closedAt IS NULL LIMIT 1')->fetch();
    jsonOut(['products' => $out, 'register' => $reg ?: null]);
}

if (preg_match('#^pos/scan/(.+)$#', $route, $m) && $method === 'GET') {
    requireAuth($pdo);
    $code = trim(urldecode($m[1]));
    if (stripos($code, 'QRP-') === 0) {
        $st = $pdo->prepare('SELECT lc.*, c.fullName, c.phone, c.customerType, c.pointsBalance, c.lifetimeSpendCents FROM LoyaltyCard lc JOIN Customer c ON c.id = lc.customerId WHERE lc.qrToken = ? LIMIT 1');
        $st->execute([strtoupper($code)]);
        $card = $st->fetch();
        if (!$card) jsonOut(['error' => "No se encontró la tarjeta {$code}."], 404);
        if ((int)$card['blocked'] === 1) jsonOut(['error' => 'Esta tarjeta está bloqueada.'], 409);
        $bens = $pdo->prepare('SELECT wb.*, wt.name AS tierName FROM WholesaleBenefit wb LEFT JOIN WholesaleTier wt ON wt.id = wb.tierId WHERE wb.customerId = ? AND wb.status = "AVAILABLE"');
        $bens->execute([$card['customerId']]);
        $bList = array_map(fn($b) => ['id' => $b['id'], 'discountPercent' => (float)$b['discountPercent'], 'status' => $b['status'], 'expiresAt' => $b['expiresAt'], 'tier' => ['name' => $b['tierName']]], $bens->fetchAll());
        jsonOut(['matchType' => 'LOYALTY_CARD', 'card' => [
            'qrToken' => $card['qrToken'],
            'cardType' => $card['cardType'],
            'customer' => [
                'id' => $card['customerId'], 'fullName' => $card['fullName'], 'phone' => $card['phone'],
                'customerType' => $card['customerType'], 'pointsBalance' => (int)$card['pointsBalance'],
                'lifetimeSpendCents' => (int)$card['lifetimeSpendCents'], 'wholesaleBenefits' => $bList,
            ],
        ]]);
    }
    $st = $pdo->prepare('SELECT * FROM Product WHERE barcode = ? AND active = 1 LIMIT 1');
    $st->execute([$code]);
    if ($prod = $st->fetch()) jsonOut(['matchType' => 'PRODUCT', 'product' => castProduct($prod)]);
    jsonOut(['error' => "No se encontró ningún producto o tarjeta con el código {$code}."], 404);
}

if ($route === 'products' && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'WAREHOUSE']);
    $sku = strtoupper(trim((string)($body['sku'] ?? '')));
    $name = trim((string)($body['name'] ?? ''));
    if ($sku === '' || $name === '') jsonOut(['error' => 'Clave y nombre son obligatorios.'], 400);
    $id = uid();
    try {
        $pdo->prepare('INSERT INTO Product (id, sku, name, brand, fragrance, presentation, volumeMl, imageUrl, priceCents, refillPriceCents, costCents, stockOnHand, lowStockAt, containsAlcohol, allowsRefill, active, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)')
            ->execute([
                $id, $sku, $name, trim((string)($body['brand'] ?? 'Perfu María')), trim((string)($body['fragrance'] ?? '')),
                trim((string)($body['presentation'] ?? '100 ml')), (int)($body['volumeMl'] ?? 100),
                $body['imageUrl'] ?: null, (int)($body['priceCents'] ?? 0),
                isset($body['refillPriceCents']) && $body['refillPriceCents'] !== null ? (int)$body['refillPriceCents'] : null,
                (int)($body['costCents'] ?? 0), (int)($body['stockOnHand'] ?? 0), (int)($body['lowStockAt'] ?? 2),
                !empty($body['containsAlcohol']) ? 1 : 0, !empty($body['allowsRefill']) ? 1 : 0, nowIso(), nowIso(),
            ]);
    } catch (Throwable) {
        jsonOut(['error' => "Ya existe un producto con la clave {$sku}."], 409);
    }
    addAudit($pdo, $actor['id'], 'product.created', 'Product', $id, ['sku' => $sku, 'name' => $name]);
    jsonOut(['ok' => true, 'id' => $id], 201);
}

if (preg_match('#^products/([^/]+)$#', $route, $m) && $method === 'PUT') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER']);
    $id = $m[1];
    $pdo->prepare('UPDATE Product SET name=?, brand=?, fragrance=?, presentation=?, volumeMl=?, priceCents=?, refillPriceCents=?, costCents=?, lowStockAt=?, containsAlcohol=?, allowsRefill=?, active=?, imageUrl=COALESCE(?, imageUrl), updatedAt=? WHERE id=?')
        ->execute([
            trim((string)($body['name'] ?? '')), trim((string)($body['brand'] ?? '')), trim((string)($body['fragrance'] ?? '')),
            trim((string)($body['presentation'] ?? '')), (int)($body['volumeMl'] ?? 100), (int)($body['priceCents'] ?? 0),
            isset($body['refillPriceCents']) && $body['refillPriceCents'] !== null ? (int)$body['refillPriceCents'] : null,
            (int)($body['costCents'] ?? 0), (int)($body['lowStockAt'] ?? 2),
            !empty($body['containsAlcohol']) ? 1 : 0, !empty($body['allowsRefill']) ? 1 : 0, !empty($body['active']) ? 1 : 0,
            array_key_exists('imageUrl', $body) ? ($body['imageUrl'] ?: null) : null, nowIso(), $id,
        ]);
    addAudit($pdo, $actor['id'], 'product.updated', 'Product', $id, ['actorName' => $actor['name'], 'priceCents' => (int)($body['priceCents'] ?? 0)]);
    jsonOut(['updatedBy' => $actor['name']]);
}

if (preg_match('#^products/([^/]+)/set-stock$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'WAREHOUSE']);
    $id = $m[1];
    $newStock = max(0, (int)($body['newStock'] ?? 0));
    $note = trim((string)($body['note'] ?? ''));
    if (strlen($note) < 3) jsonOut(['error' => 'Escribe el motivo del cambio.'], 400);
    $st = $pdo->prepare('SELECT name, stockOnHand FROM Product WHERE id = ?');
    $st->execute([$id]);
    $p = $st->fetch();
    if (!$p) jsonOut(['error' => 'Producto no encontrado.'], 404);
    $delta = $newStock - (int)$p['stockOnHand'];
    $pdo->prepare('UPDATE Product SET stockOnHand = ?, updatedAt = ? WHERE id = ?')->execute([$newStock, nowIso(), $id]);
    $pdo->prepare('INSERT INTO StockMovement (id, productId, actorId, type, quantity, note, createdAt) VALUES (?, ?, ?, "ADJUSTMENT", ?, ?, ?)')
        ->execute([uid(), $id, $actor['id'], $delta, "Editado por {$actor['name']}: {$note}", nowIso()]);
    jsonOut(['stockOnHand' => $newStock, 'changedBy' => $actor['name']]);
}

if ($route === 'products/movements' && $method === 'GET') {
    requireAuth($pdo);
    $rows = $pdo->query('SELECT m.id, m.type, m.quantity, m.note, m.createdAt, p.name AS productName, COALESCE(u.name, "Sistema") AS actorName FROM StockMovement m LEFT JOIN Product p ON p.id = m.productId LEFT JOIN User u ON u.id = m.actorId ORDER BY m.createdAt DESC LIMIT 50')->fetchAll();
    jsonOut(['movements' => $rows]);
}

if ($route === 'admin/barcodes' && $method === 'GET') {
    requireAuth($pdo, ['ADMIN', 'MANAGER', 'WAREHOUSE']);
    $pending = $pdo->query('SELECT id, sku, name, brand, fragrance, presentation FROM Product WHERE active = 1 AND barcode IS NULL ORDER BY name ASC')->fetchAll();
    $assigned = $pdo->query('SELECT id, sku, name, brand, fragrance, presentation, barcode FROM Product WHERE active = 1 AND barcode IS NOT NULL ORDER BY name ASC')->fetchAll();
    jsonOut(['products' => $pending, 'assigned' => $assigned]);
}

if ($route === 'admin/barcodes' && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'WAREHOUSE']);
    $ids = array_values(array_unique((array)($body['ids'] ?? [])));
    $assigned = [];
    $pdo->beginTransaction();
    foreach ($ids as $pid) {
        $st = $pdo->prepare('SELECT id, sku, name, brand, fragrance, presentation FROM Product WHERE id = ? AND barcode IS NULL');
        $st->execute([$pid]);
        $p = $st->fetch();
        if (!$p) { $pdo->rollBack(); jsonOut(['error' => 'Uno o más productos ya tienen código.'], 409); }
        $bc = createInternalEan13(nextSeq($pdo, 'product_barcode_seq'));
        $pdo->prepare('UPDATE Product SET barcode = ?, updatedAt = ? WHERE id = ?')->execute([$bc, nowIso(), $pid]);
        $p['barcode'] = $bc;
        $assigned[] = $p;
    }
    $pdo->commit();
    jsonOut(['products' => $assigned], 201);
}

if ($route === 'raw-materials' && $method === 'GET') {
    requireAuth($pdo);
    $mats = array_map('castMaterial', $pdo->query('SELECT * FROM RawMaterial WHERE active = 1 ORDER BY materialType, name')->fetchAll());
    $movs = $pdo->query('SELECT m.*, r.name AS matName, r.internalCode, r.unitOfMeasure, COALESCE(u.name, "Sistema") AS actorName FROM RawMaterialMovement m LEFT JOIN RawMaterial r ON r.id = m.rawMaterialId LEFT JOIN User u ON u.id = m.actorId ORDER BY m.createdAt DESC LIMIT 50')->fetchAll();
    $movOut = array_map(fn($x) => [
        'id' => $x['id'], 'movementType' => $x['movementType'], 'previousStock' => (float)$x['previousStock'],
        'quantityDelta' => (float)$x['quantityDelta'], 'resultingStock' => (float)$x['resultingStock'],
        'note' => $x['note'], 'createdAt' => $x['createdAt'], 'actorName' => $x['actorName'],
        'rawMaterial' => ['name' => $x['matName'], 'internalCode' => $x['internalCode'], 'unitOfMeasure' => $x['unitOfMeasure']],
    ], $movs);
    jsonOut(['materials' => $mats, 'movements' => $movOut]);
}

if ($route === 'raw-materials' && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'WAREHOUSE', 'FORMULATOR']);
    $type = (string)($body['materialType'] ?? 'ESSENCE');
    $prefix = $type === 'ESSENCE' ? 'ESE' : (in_array($type, ['CONTAINER','ATOMIZER','CAP'], true) ? 'ENV' : 'MAT');
    $code = $prefix . '-' . str_pad((string)nextSeq($pdo, 'raw_material_code_seq'), 6, '0', STR_PAD_LEFT);
    $id = uid();
    $pdo->prepare('INSERT INTO RawMaterial (id, internalCode, name, materialType, unitOfMeasure, densityGPerMl, costPerUnitCents, stockOnHand, minStock, supplierName, active, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1, ?, ?)')
        ->execute([$id, $code, trim((string)($body['name'] ?? '')), $type, (string)($body['unitOfMeasure'] ?? 'GRAM'), (float)($body['densityGPerMl'] ?? 0.9), (int)($body['costPerUnitCents'] ?? 0), (float)($body['minStock'] ?? 0), trim((string)($body['supplierName'] ?? '')), nowIso(), nowIso()]);
    jsonOut(['ok' => true, 'id' => $id], 201);
}

if ($route === 'raw-materials/barcodes' && $method === 'POST') {
    requireAuth($pdo, ['ADMIN', 'MANAGER', 'WAREHOUSE']);
    $ids = array_values(array_unique((array)($body['ids'] ?? [])));
    $assigned = [];
    foreach ($ids as $mid) {
        $st = $pdo->prepare('SELECT * FROM RawMaterial WHERE id = ? AND barcode IS NULL');
        $st->execute([$mid]);
        $m = $st->fetch();
        if (!$m) continue;
        $pdo->prepare('UPDATE RawMaterial SET barcode = internalCode, updatedAt = ? WHERE id = ?')->execute([nowIso(), $mid]);
        $m['barcode'] = $m['internalCode'];
        $assigned[] = castMaterial($m);
    }
    jsonOut(['materials' => $assigned], 201);
}

if (preg_match('#^raw-materials/([^/]+)/set-stock$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'WAREHOUSE', 'FORMULATOR']);
    $id = $m[1];
    $newStock = max(0.0, (float)($body['newStock'] ?? 0));
    $note = trim((string)($body['note'] ?? ''));
    if (strlen($note) < 3) jsonOut(['error' => 'Escribe el motivo del cambio.'], 400);
    $st = $pdo->prepare('SELECT stockOnHand FROM RawMaterial WHERE id = ?');
    $st->execute([$id]);
    $prev = (float)$st->fetchColumn();
    $pdo->prepare('UPDATE RawMaterial SET stockOnHand = ?, updatedAt = ? WHERE id = ?')->execute([$newStock, nowIso(), $id]);
    $pdo->prepare('INSERT INTO RawMaterialMovement (id, rawMaterialId, actorId, movementType, previousStock, quantityDelta, resultingStock, note, createdAt) VALUES (?, ?, ?, "ADJUSTMENT", ?, ?, ?, ?, ?)')
        ->execute([uid(), $id, $actor['id'], $prev, $newStock - $prev, $newStock, "Editado por {$actor['name']}: {$note}", nowIso()]);
    jsonOut(['stockOnHand' => $newStock, 'changedBy' => $actor['name']]);
}

if (preg_match('#^raw-materials/([^/]+)/lots$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'WAREHOUSE']);
    $id = $m[1];
    $qty = (float)($body['quantity'] ?? 0);
    if ($qty <= 0) jsonOut(['error' => 'Cantidad inválida.'], 400);
    $st = $pdo->prepare('SELECT stockOnHand FROM RawMaterial WHERE id = ?');
    $st->execute([$id]);
    $prev = (float)$st->fetchColumn();
    $next = $prev + $qty;
    $pdo->prepare('UPDATE RawMaterial SET stockOnHand = ?, updatedAt = ? WHERE id = ?')->execute([$next, nowIso(), $id]);
    $pdo->prepare('INSERT INTO RawMaterialMovement (id, rawMaterialId, actorId, movementType, previousStock, quantityDelta, resultingStock, note, createdAt) VALUES (?, ?, ?, "PURCHASE_IN", ?, ?, ?, ?, ?)')
        ->execute([uid(), $id, $actor['id'], $prev, $qty, $next, 'Entrada de lote ' . trim((string)($body['lotCode'] ?? '')), nowIso()]);
    jsonOut(['stockOnHand' => $next], 201);
}

if (preg_match('#^raw-materials/([^/]+)/adjust$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'WAREHOUSE', 'FORMULATOR']);
    $id = $m[1];
    $delta = (float)($body['quantityDelta'] ?? 0);
    $st = $pdo->prepare('SELECT stockOnHand FROM RawMaterial WHERE id = ?');
    $st->execute([$id]);
    $prev = (float)$st->fetchColumn();
    $next = max(0.0, $prev + $delta);
    $pdo->prepare('UPDATE RawMaterial SET stockOnHand = ?, updatedAt = ? WHERE id = ?')->execute([$next, nowIso(), $id]);
    $pdo->prepare('INSERT INTO RawMaterialMovement (id, rawMaterialId, actorId, movementType, previousStock, quantityDelta, resultingStock, note, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        ->execute([uid(), $id, $actor['id'], (string)($body['movementType'] ?? 'WASTE'), $prev, $delta, $next, trim((string)($body['note'] ?? '')), nowIso()]);
    jsonOut(['stockOnHand' => $next]);
}

if ($route === 'formulas' && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'FORMULATOR']);
    $pid = (string)($body['productId'] ?? '');
    $pdo->prepare('UPDATE ProductFormula SET active = 0 WHERE productId = ?')->execute([$pid]);
    $fid = uid();
    $pdo->prepare('INSERT INTO ProductFormula (id, productId, version, baseVolumeMl, essenceMaterialId, essenceGrams, perfumolMaterialId, perfumolGrams, containerMaterialId, active, createdAt) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, 1, ?)')
        ->execute([$fid, $pid, (int)($body['baseVolumeMl'] ?? 100), (string)$body['essenceMaterialId'], (float)$body['essenceGrams'], (string)$body['perfumolMaterialId'], (float)$body['perfumolGrams'], $body['containerMaterialId'] ?: null, nowIso()]);
    jsonOut(['ok' => true, 'id' => $fid], 201);
}

if ($route === 'pos/register/summary' && $method === 'GET') {
    requireAuth($pdo);
    $open = $pdo->query('SELECT r.*, u.name AS openedByName FROM CashRegister r LEFT JOIN User u ON u.id = r.openedById WHERE r.closedAt IS NULL LIMIT 1')->fetch();
    $current = null;
    if ($open) {
        $s = $pdo->prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(totalCents),0) AS tot, COALESCE(SUM(cashPaidCents),0) AS cash, COALESCE(SUM(cardPaidCents),0) AS card, COALESCE(SUM(transferPaidCents),0) AS trans, COALESCE(SUM(discountCents),0) AS disc FROM Sale WHERE registerId = ?');
        $s->execute([$open['id']]);
        $sr = $s->fetch();
        $ms = $pdo->prepare('SELECT m.*, COALESCE(u.name, "Personal") AS actorName FROM CashMovement m LEFT JOIN User u ON u.id = m.actorId WHERE m.registerId = ? ORDER BY m.createdAt DESC');
        $ms->execute([$open['id']]);
        $movs = $ms->fetchAll();
        $cashIn = 0; $withdrawals = 0; $expenses = 0;
        foreach ($movs as $mv) {
            if ($mv['movementType'] === 'CASH_IN') $cashIn += (int)$mv['amountCents'];
            elseif ($mv['movementType'] === 'WITHDRAWAL') $withdrawals += (int)$mv['amountCents'];
            else $expenses += (int)$mv['amountCents'];
        }
        $expected = (int)$open['openingCents'] + (int)$sr['cash'] + $cashIn - (int)$open['refundCents'] - $withdrawals - $expenses;
        $current = [
            'id' => $open['id'], 'openingCents' => (int)$open['openingCents'], 'refundCents' => (int)$open['refundCents'],
            'openedAt' => $open['openedAt'], 'openedByName' => $open['openedByName'] ?? 'Personal',
            'salesCount' => (int)$sr['cnt'], 'salesTotalCents' => (int)$sr['tot'],
            'cashSalesCents' => (int)$sr['cash'], 'cardSalesCents' => (int)$sr['card'], 'transferSalesCents' => (int)$sr['trans'],
            'discountsTotalCents' => (int)$sr['disc'], 'cashInCents' => $cashIn, 'withdrawalsCents' => $withdrawals,
            'expensesCents' => $expenses, 'expectedCashCents' => $expected,
            'movements' => array_map(fn($x) => ['id' => $x['id'], 'movementType' => $x['movementType'], 'amountCents' => (int)$x['amountCents'], 'reason' => $x['reason'], 'createdAt' => $x['createdAt'], 'actorName' => $x['actorName']], $movs),
        ];
    }
    $closed = $pdo->query('SELECT r.*, u1.name AS openedByName, u2.name AS closedByName FROM CashRegister r LEFT JOIN User u1 ON u1.id = r.openedById LEFT JOIN User u2 ON u2.id = r.closedById WHERE r.closedAt IS NOT NULL ORDER BY r.closedAt DESC LIMIT 20')->fetchAll();
    $history = [];
    foreach ($closed as $c) {
        $s = $pdo->prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(totalCents),0) AS tot, COALESCE(SUM(cashPaidCents),0) AS cash FROM Sale WHERE registerId = ?');
        $s->execute([$c['id']]);
        $sr = $s->fetch();
        $exp = (int)$c['openingCents'] + (int)$sr['cash'] - (int)$c['refundCents'];
        $cntd = (int)($c['closingCents'] ?? 0);
        $history[] = [
            'id' => $c['id'], 'openedAt' => $c['openedAt'], 'closedAt' => $c['closedAt'],
            'openedByName' => $c['openedByName'] ?? 'Personal', 'closedByName' => $c['closedByName'] ?? 'Personal',
            'openingCents' => (int)$c['openingCents'], 'salesCount' => (int)$sr['cnt'], 'salesTotalCents' => (int)$sr['tot'],
            'refundCents' => (int)$c['refundCents'], 'expectedCashCents' => $exp, 'countedCashCents' => $cntd, 'differenceCents' => $cntd - $exp,
        ];
    }
    jsonOut(['current' => $current, 'history' => $history]);
}

if ($route === 'pos/register/movements' && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'CASHIER']);
    $open = $pdo->query('SELECT id FROM CashRegister WHERE closedAt IS NULL LIMIT 1')->fetch();
    if (!$open) jsonOut(['error' => 'Abre la caja primero.'], 409);
    $amt = (int)($body['amountCents'] ?? 0);
    $reason = trim((string)($body['reason'] ?? ''));
    if ($amt <= 0 || strlen($reason) < 3) jsonOut(['error' => 'Indica monto y motivo.'], 400);
    $pdo->prepare('INSERT INTO CashMovement (id, registerId, actorId, movementType, amountCents, reason, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
        ->execute([uid(), $open['id'], $actor['id'], (string)($body['movementType'] ?? 'EXPENSE'), $amt, $reason, nowIso()]);
    jsonOut(['ok' => true], 201);
}

if ($route === 'pos/register' && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'CASHIER']);
    $action = (string)($body['action'] ?? '');
    $open = $pdo->query('SELECT * FROM CashRegister WHERE closedAt IS NULL LIMIT 1')->fetch();
    if ($action === 'open') {
        if ($open) jsonOut(['error' => 'Ya hay una caja abierta.'], 409);
        $id = uid();
        $pdo->prepare('INSERT INTO CashRegister (id, openingCents, refundCents, openedAt, openedById) VALUES (?, ?, 0, ?, ?)')
            ->execute([$id, max(0, (int)($body['amountCents'] ?? 0)), nowIso(), $actor['id']]);
        jsonOut(['ok' => true], 201);
    }
    if ($action === 'close') {
        if (!$open) jsonOut(['error' => 'No hay una caja abierta.'], 409);
        $s = $pdo->prepare('SELECT COALESCE(SUM(cashPaidCents),0) FROM Sale WHERE registerId = ?');
        $s->execute([$open['id']]);
        $exp = (int)$open['openingCents'] + (int)$s->fetchColumn() - (int)$open['refundCents'];
        $cntd = max(0, (int)($body['amountCents'] ?? 0));
        $pdo->prepare('UPDATE CashRegister SET closingCents = ?, closedAt = ?, closedById = ? WHERE id = ?')
            ->execute([$cntd, nowIso(), $actor['id'], $open['id']]);
        jsonOut(['cut' => ['expectedCents' => $exp, 'countedCents' => $cntd, 'differenceCents' => $cntd - $exp, 'closedByName' => $actor['name']]]);
    }
    jsonOut(['error' => 'Acción inválida.'], 400);
}

if ($route === 'pos/sales' && $method === 'GET') {
    requireAuth($pdo);
    $sales = $pdo->query('SELECT s.*, c.fullName AS customerName, c.phone AS customerPhone, c.pointsBalance AS customerPoints, c.lifetimeSpendCents AS customerSpend FROM Sale s LEFT JOIN Customer c ON c.id = s.customerId ORDER BY s.createdAt DESC LIMIT 100')->fetchAll();
    foreach ($sales as &$s) {
        $st = $pdo->prepare('SELECT l.*, p.name AS prodName, p.sku AS prodSku FROM SaleLine l LEFT JOIN Product p ON p.id = l.productId WHERE l.saleId = ?');
        $st->execute([$s['id']]);
        $s['lines'] = array_map(fn($l) => [
            'id' => $l['id'],
            'quantity' => (int)$l['quantity'],
            'returnedQuantity' => (int)$l['returnedQuantity'],
            'unitPriceCents' => (int)$l['unitPriceCents'],
            'lineTotalCents' => (int)$l['lineTotalCents'],
            'volumeMl' => (int)($l['volumeMl'] ?? 100),
            'product' => ['name' => $l['itemLabel'] ?: ($l['prodName'] ?? 'Perfume'), 'sku' => $l['prodSku'] ?? ''],
        ], $st->fetchAll());
        $s['receiptNumber'] = (int)$s['receiptNumber'];
        $s['subtotalCents'] = (int)$s['subtotalCents'];
        $s['discountCents'] = (int)$s['discountCents'];
        $s['totalCents'] = (int)$s['totalCents'];
        $s['cashReceivedCents'] = (int)$s['cashReceivedCents'];
        $s['changeGivenCents'] = (int)$s['changeGivenCents'];
        $s['pointsEarned'] = (int)$s['pointsEarned'];
        $s['customerPoints'] = (int)($s['customerPoints'] ?? 0);
        $s['customerSpend'] = (int)($s['customerSpend'] ?? 0);
    }
    jsonOut(['sales' => $sales]);
}

if (preg_match('#^pos/sales/([^/]+)/cancel$#', $route, $m) && $method === 'POST') {
    requireAuth($pdo, ['ADMIN', 'MANAGER', 'CASHIER']);
    $authEmail = strtolower(trim((string)($body['authEmail'] ?? '')));
    $authPassword = (string)($body['authPassword'] ?? '');
    if ($authEmail === '' || $authPassword === '') {
        jsonOut(['error' => 'Se requiere correo y contraseña de personal autorizado.'], 401);
    }
    $ust = $pdo->prepare('SELECT * FROM User WHERE email = ? AND disabled = 0 LIMIT 1');
    $ust->execute([$authEmail]);
    $authUser = $ust->fetch();
    if (!$authUser || !password_verify($authPassword, (string)$authUser['passwordHash'])) {
        jsonOut(['error' => 'Correo o contraseña incorrectos.'], 401);
    }
    if (!in_array(strtoupper((string)$authUser['role']), ['ADMIN', 'MANAGER'], true)) {
        jsonOut(['error' => 'Solo un Administrador o Gerente puede cancelar una venta.'], 403);
    }

    $saleId = $m[1];
    $sst = $pdo->prepare('SELECT * FROM Sale WHERE id = ? LIMIT 1');
    $sst->execute([$saleId]);
    $sale = $sst->fetch();
    if (!$sale) jsonOut(['error' => 'Venta no encontrada.'], 404);

    $lst = $pdo->prepare('SELECT * FROM SaleLine WHERE saleId = ?');
    $lst->execute([$saleId]);
    $lines = $lst->fetchAll();

    $pdo->beginTransaction();
    try {
        $refundTotal = 0;
        foreach ($lines as $l) {
            $rem = (int)$l['quantity'] - (int)$l['returnedQuantity'];
            if ($rem <= 0) continue;
            $refundTotal += (int)$l['unitPriceCents'] * $rem;
            $pdo->prepare('UPDATE SaleLine SET returnedQuantity = quantity WHERE id = ?')->execute([$l['id']]);
            if ($l['productId']) {
                $pdo->prepare('UPDATE Product SET stockOnHand = stockOnHand + ?, updatedAt = ? WHERE id = ?')
                    ->execute([$rem, nowIso(), $l['productId']]);
                $pdo->prepare('INSERT INTO StockMovement (id, productId, actorId, type, quantity, note, createdAt) VALUES (?, ?, ?, "RETURN", ?, ?, ?)')
                    ->execute([uid(), $l['productId'], $authUser['id'], $rem, "Cancelación Ticket #{$sale['receiptNumber']} por {$authUser['name']}", nowIso()]);
            }
        }
        if ($refundTotal <= 0) {
            $pdo->rollBack();
            jsonOut(['error' => 'Esta venta ya fue cancelada o devuelta por completo.'], 409);
        }
        $open = $pdo->query('SELECT * FROM CashRegister WHERE closedAt IS NULL LIMIT 1')->fetch();
        if ($open) {
            $pdo->prepare('UPDATE CashRegister SET refundCents = refundCents + ? WHERE id = ?')->execute([$refundTotal, $open['id']]);
        }
        if (!empty($sale['customerId'])) {
            $pdo->prepare('UPDATE Customer SET lifetimeSpendCents = MAX(0, lifetimeSpendCents - ?), pointsBalance = MAX(0, pointsBalance - ?) WHERE id = ?')
                ->execute([(int)$sale['totalCents'], (int)$sale['pointsEarned'], $sale['customerId']]);
        }
        $pdo->commit();
        jsonOut(['ok' => true, 'refundCents' => $refundTotal, 'authorizedBy' => $authUser['name']]);
    } catch (Throwable $e) {
        $pdo->rollBack();
        jsonOut(['error' => $e->getMessage()], 500);
    }
}

if ($route === 'pos/sales' && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'CASHIER']);
    $lines = (array)($body['lines'] ?? []);
    if (!$lines) jsonOut(['error' => 'Agrega productos al ticket.'], 400);
    $open = $pdo->query('SELECT * FROM CashRegister WHERE closedAt IS NULL LIMIT 1')->fetch();
    if (!$open) jsonOut(['error' => 'Abre la caja antes de cobrar.'], 409);

    $pdo->beginTransaction();
    try {
        $saleId = uid();
        $receiptNo = nextSeq($pdo, 'receipt_seq');
        $subtotal = 0;
        $preparedLines = [];

        foreach ($lines as $lr) {
            $qty = max(1, (int)($lr['quantity'] ?? 1));
            $mode = strtoupper((string)($lr['serviceMode'] ?? 'WITH_CONTAINER'));
            if (!empty($lr['essenceMaterialId'])) {
                $essId = (string)$lr['essenceMaterialId'];
                $essG = (float)($lr['essenceGrams'] ?? 30) * $qty;
                $perfG = (float)($lr['perfumolGrams'] ?? 70) * $qty;
                deductRaw($pdo, $essId, $essG, $actor['id'], "Venta #{$receiptNo}");
                if ($perfG > 0) {
                    $perfId = $pdo->query('SELECT id FROM RawMaterial WHERE active = 1 AND materialType = "PERFUMOL" LIMIT 1')->fetchColumn();
                    if ($perfId) deductRaw($pdo, (string)$perfId, $perfG, $actor['id'], "Perfumol venta #{$receiptNo}");
                }
                if (!empty($lr['containerMaterialId'])) {
                    deductRaw($pdo, (string)$lr['containerMaterialId'], $qty, $actor['id'], "Envase venta #{$receiptNo}");
                }
                $unitPrice = max(0, (int)($lr['unitPriceCents'] ?? 0));
                $lineTot = $unitPrice * $qty;
                $subtotal += $lineTot;
                $preparedLines[] = [null, (string)($lr['itemLabel'] ?? 'Fragancia'), $qty, $unitPrice, $lineTot, $mode, (int)($lr['customVolumeMl'] ?? 100), $essG, $perfG, (int)round($lineTot * 0.45)];
            } else {
                $pid = (string)($lr['productId'] ?? '');
                $st = $pdo->prepare('SELECT * FROM Product WHERE id = ? AND active = 1');
                $st->execute([$pid]);
                $prod = $st->fetch();
                if (!$prod) throw new RuntimeException('Producto no disponible.');
                if ((int)$prod['stockOnHand'] < $qty) throw new RuntimeException("Sin existencia suficiente de {$prod['name']}.");
                $pdo->prepare('UPDATE Product SET stockOnHand = stockOnHand - ?, updatedAt = ? WHERE id = ?')->execute([$qty, nowIso(), $pid]);
                $pdo->prepare('INSERT INTO StockMovement (id, productId, actorId, type, quantity, note, createdAt) VALUES (?, ?, ?, "POS_SALE", ?, ?, ?)')
                    ->execute([uid(), $pid, $actor['id'], -$qty, "Venta #{$receiptNo}", nowIso()]);

                $isRefill = $mode === 'REFILL';
                $reqUnitPrice = isset($lr['unitPriceCents']) && (int)$lr['unitPriceCents'] > 0 ? (int)$lr['unitPriceCents'] : null;
                $unitPrice = $reqUnitPrice ?? (($isRefill && $prod['refillPriceCents'] !== null) ? (int)$prod['refillPriceCents'] : (int)$prod['priceCents']);
                $lineTot = $unitPrice * $qty;
                $subtotal += $lineTot;
                $lineLabel = !empty($lr['itemLabel']) ? (string)$lr['itemLabel'] : $prod['name'];
                $preparedLines[] = [$pid, $lineLabel, $qty, $unitPrice, $lineTot, $mode, (int)($lr['customVolumeMl'] ?? 100), 0, 0, (int)$prod['costCents'] * $qty];
            }
        }

        $loyaltyToken = trim((string)($body['loyaltyQrToken'] ?? ''));
        $customerRow = null;
        $cardRow = null;
        if ($loyaltyToken !== '') {
            $cst = $pdo->prepare('SELECT lc.cardType, lc.blocked, c.* FROM LoyaltyCard lc JOIN Customer c ON c.id = lc.customerId WHERE lc.qrToken = ? AND c.active = 1 LIMIT 1');
            $cst->execute([$loyaltyToken]);
            $foundCard = $cst->fetch();
            if ($foundCard && !(int)$foundCard['blocked']) {
                $customerRow = $foundCard;
                $cardRow = $foundCard;
            }
        }

        $pointsRedeemed = 0;
        $loyaltyDiscount = 0;
        if ($customerRow && strtoupper((string)$cardRow['cardType']) === 'RETAIL') {
            $reqPts = max(0, (int)($body['pointsToRedeem'] ?? 0));
            $availPts = max(0, (int)$customerRow['pointsBalance']);
            $pointsRedeemed = min($reqPts, $availPts, (int)floor($subtotal / 100));
            $loyaltyDiscount = $pointsRedeemed * 100;
        }

        $manualDiscount = max(0, (int)($body['manualDiscountCents'] ?? 0));
        $discount = min($subtotal, $loyaltyDiscount + $manualDiscount);
        $taxCents = !empty($body['includeVat']) ? (int)round(($subtotal - $discount) * 0.16) : 0;
        $total = max(0, $subtotal - $discount + $taxCents);

        $pointsEarned = 0;
        $newPointsBalance = $customerRow ? (int)$customerRow['pointsBalance'] : 0;
        $newLifetimeSpend = $customerRow ? (int)$customerRow['lifetimeSpendCents'] : 0;
        $unlockedTier = null;

        if ($customerRow) {
            $prevSpend = (int)$customerRow['lifetimeSpendCents'];
            $newLifetimeSpend = $prevSpend + $total;
            if (strtoupper((string)$cardRow['cardType']) === 'RETAIL') {
                $pointsEarned = (int)floor($total / 2000); // 1 punto por cada $20 MXN
                $newPointsBalance = max(0, (int)$customerRow['pointsBalance'] - $pointsRedeemed) + $pointsEarned;
            }
            $pdo->prepare('UPDATE Customer SET pointsBalance = ?, lifetimeSpendCents = ? WHERE id = ?')
                ->execute([$newPointsBalance, $newLifetimeSpend, $customerRow['id']]);

            if (strtoupper((string)$cardRow['cardType']) === 'WHOLESALE') {
                $tst = $pdo->prepare('SELECT name, discountPercent FROM WholesaleTier WHERE active = 1 AND minLifetimeSpendCents > ? AND minLifetimeSpendCents <= ? ORDER BY minLifetimeSpendCents DESC LIMIT 1');
                $tst->execute([$prevSpend, $newLifetimeSpend]);
                $tierHit = $tst->fetch();
                if ($tierHit) {
                    $unlockedTier = ['tier' => $tierHit['name'], 'discountPercent' => (float)$tierHit['discountPercent']];
                }
            }
        }

        $pm = strtoupper((string)($body['paymentMethod'] ?? 'CASH'));
        $cashRec = (int)($body['cashReceivedCents'] ?? $total);
        if ($pm === 'CASH' && $cashRec < $total) $cashRec = $total;
        $cashPaid = $pm === 'CASH' ? $total : ($pm === 'MIXED' ? min((int)($body['cashReceivedCents'] ?? 0), $total) : 0);
        $cardPaid = $pm === 'CARD' ? $total : ($pm === 'MIXED' ? (int)($body['cardPaidCents'] ?? 0) : 0);
        $transPaid = $pm === 'TRANSFER' ? $total : ($pm === 'MIXED' ? (int)($body['transferPaidCents'] ?? 0) : 0);
        $change = $pm === 'CASH' ? max(0, $cashRec - $total) : 0;

        $pdo->prepare('INSERT INTO Sale (id, idempotencyKey, receiptNumber, cashierId, customerId, registerId, subtotalCents, discountCents, totalCents, paymentMethod, cashPaidCents, cardPaidCents, transferPaidCents, cashReceivedCents, changeGivenCents, pointsEarned, pointsRedeemed, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$saleId, (string)($body['idempotencyKey'] ?? uid()), $receiptNo, $actor['id'], $customerRow ? $customerRow['id'] : null, $open['id'], $subtotal, $discount, $total, $pm, $cashPaid, $cardPaid, $transPaid, $cashRec, $change, $pointsEarned, $pointsRedeemed, nowIso()]);

        foreach ($preparedLines as $pl) {
            $pdo->prepare('INSERT INTO SaleLine (id, saleId, productId, itemLabel, quantity, unitPriceCents, lineTotalCents, returnedQuantity, serviceMode, volumeMl, essenceGramsUsed, perfumolGramsUsed, productionCostCents) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)')
                ->execute([uid(), $saleId, $pl[0], $pl[1], $pl[2], $pl[3], $pl[4], $pl[5], $pl[6], $pl[7], $pl[8], $pl[9]]);
        }
        $pdo->commit();
        jsonOut([
            'sale' => [
                'id' => $saleId,
                'receiptNumber' => $receiptNo,
                'subtotalCents' => $subtotal,
                'discountCents' => $discount,
                'taxCents' => $taxCents,
                'totalCents' => $total,
                'pointsEarned' => $pointsEarned,
                'pointsRedeemed' => $pointsRedeemed,
                'newPointsBalance' => $newPointsBalance,
                'newLifetimeSpendCents' => $newLifetimeSpend,
                'customerName' => $customerRow ? $customerRow['fullName'] : null,
                'paymentMethod' => $pm,
                'cashReceivedCents' => $cashRec,
                'changeGivenCents' => $change,
                'createdAt' => nowIso(),
            ],
            'unlockedWholesaleBenefit' => $unlockedTier,
        ], 201);
    } catch (Throwable $e) {
        $pdo->rollBack();
        jsonOut(['error' => $e->getMessage()], 409);
    }
}

if ($route === 'documents/upload' && $method === 'POST') {
    requireAuth($pdo);
    $b64 = (string)($body['pdfBase64'] ?? '');
    $prefix = preg_replace('/[^A-Za-z0-9_-]/', '', (string)($body['prefix'] ?? 'TKT'));
    if ($b64 === '') jsonOut(['error' => 'PDF vacío.'], 400);
    $bin = base64_decode($b64, true);
    if ($bin === false || strlen($bin) < 100) jsonOut(['error' => 'PDF inválido.'], 400);
    $dir = __DIR__ . '/private_data/tickets';
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    $fname = $prefix . '_' . bin2hex(random_bytes(5)) . '.pdf';
    file_put_contents($dir . '/' . $fname, $bin);
    $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'perfumaria.gt.tc';
    jsonOut(['url' => "{$scheme}://{$host}/api/documents/view/{$fname}", 'filename' => $fname], 201);
}

if (preg_match('#^documents/view/([A-Za-z0-9_-]+\.pdf)$#', $route, $m) && $method === 'GET') {
    $file = __DIR__ . '/private_data/tickets/' . $m[1];
    if (!is_file($file)) jsonOut(['error' => 'Documento no encontrado.'], 404);
    header('Content-Type: application/pdf');
    header('Content-Disposition: inline; filename="' . $m[1] . '"');
    header('Content-Length: ' . filesize($file));
    readfile($file);
    exit;
}

if ($route === 'pos/returns' && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'CASHIER']);
    $authEmail = strtolower(trim((string)($body['authEmail'] ?? '')));
    $authPassword = (string)($body['authPassword'] ?? '');
    if ($authEmail === '' || $authPassword === '') {
        jsonOut(['error' => 'Se requiere usuario y contraseña para autorizar la devolución.'], 401);
    }
    $ust = $pdo->prepare('SELECT * FROM User WHERE email = ? AND disabled = 0 LIMIT 1');
    $ust->execute([$authEmail]);
    $authUser = $ust->fetch();
    if (!$authUser || !password_verify($authPassword, (string)$authUser['passwordHash'])) {
        jsonOut(['error' => 'Usuario o contraseña incorrectos para autorizar la devolución.'], 401);
    }
    $open = $pdo->query('SELECT * FROM CashRegister WHERE closedAt IS NULL LIMIT 1')->fetch();
    if (!$open) jsonOut(['error' => 'Abre la caja en "Corte y Arqueo" antes de registrar una devolución.'], 409);
    $lineId = (string)($body['saleLineId'] ?? '');
    $qty = max(1, (int)($body['quantity'] ?? 1));
    $st = $pdo->prepare('SELECT * FROM SaleLine WHERE id = ?');
    $st->execute([$lineId]);
    $l = $st->fetch();
    if (!$l || ((int)$l['quantity'] - (int)$l['returnedQuantity']) < $qty) jsonOut(['error' => 'Cantidad no disponible para devolución.'], 409);
    $refund = (int)$l['unitPriceCents'] * $qty;
    $pdo->prepare('UPDATE SaleLine SET returnedQuantity = returnedQuantity + ? WHERE id = ?')->execute([$qty, $lineId]);
    $pdo->prepare('UPDATE CashRegister SET refundCents = refundCents + ? WHERE id = ?')->execute([$refund, $open['id']]);
    if ($l['productId']) {
        $pdo->prepare('UPDATE Product SET stockOnHand = stockOnHand + ? WHERE id = ?')->execute([$qty, $l['productId']]);
    }
    jsonOut(['refundCents' => $refund, 'pointsReversed' => 0, 'authorizedBy' => $authUser['name']]);
}

if (preg_match('#^pos/sales/([^/]+)/cancel$#', $route, $m) && $method === 'POST') {
    requireAuth($pdo, ['ADMIN', 'MANAGER', 'CASHIER']);
    $authEmail = strtolower(trim((string)($body['authEmail'] ?? '')));
    $authPassword = (string)($body['authPassword'] ?? '');
    if ($authEmail === '' || $authPassword === '') {
        jsonOut(['error' => 'Se requiere correo y contraseña de personal autorizado.'], 401);
    }
    $ust = $pdo->prepare('SELECT * FROM User WHERE email = ? AND disabled = 0 LIMIT 1');
    $ust->execute([$authEmail]);
    $authUser = $ust->fetch();
    if (!$authUser || !password_verify($authPassword, (string)$authUser['passwordHash'])) {
        jsonOut(['error' => 'Correo o contraseña incorrectos.'], 401);
    }
    if (!in_array($authUser['role'], ['ADMIN', 'MANAGER'], true)) {
        jsonOut(['error' => 'Solo un Administrador o Gerente puede cancelar una venta.'], 403);
    }
    $saleId = $m[1];
    $sst = $pdo->prepare('SELECT * FROM Sale WHERE id = ? LIMIT 1');
    $sst->execute([$saleId]);
    $sale = $sst->fetch();
    if (!$sale) jsonOut(['error' => 'Venta no encontrada.'], 404);

    $pdo->beginTransaction();
    try {
        $lst = $pdo->prepare('SELECT * FROM SaleLine WHERE saleId = ?');
        $lst->execute([$saleId]);
        $lines = $lst->fetchAll();
        $refundTotal = 0;
        foreach ($lines as $l) {
            $rem = (int)$l['quantity'] - (int)$l['returnedQuantity'];
            if ($rem <= 0) continue;
            $refundTotal += (int)$l['unitPriceCents'] * $rem;
            $pdo->prepare('UPDATE SaleLine SET returnedQuantity = quantity WHERE id = ?')->execute([$l['id']]);
            if ($l['productId']) {
                $pdo->prepare('UPDATE Product SET stockOnHand = stockOnHand + ? WHERE id = ?')->execute([$rem, $l['productId']]);
                $pdo->prepare('INSERT INTO StockMovement (id, productId, actorId, type, quantity, note, createdAt) VALUES (?, ?, ?, "RETURN", ?, ?, ?)')
                    ->execute([uid(), $l['productId'], $authUser['id'], $rem, "Cancelación Ticket #{$sale['receiptNumber']} por {$authUser['name']}", nowIso()]);
            }
        }
        if ($refundTotal === 0) {
            $pdo->rollBack();
            jsonOut(['error' => 'Esta venta ya fue cancelada o devuelta por completo.'], 409);
        }
        $open = $pdo->query('SELECT * FROM CashRegister WHERE closedAt IS NULL LIMIT 1')->fetch();
        if ($open) {
            $pdo->prepare('UPDATE CashRegister SET refundCents = refundCents + ? WHERE id = ?')->execute([$refundTotal, $open['id']]);
        }
        if (!empty($sale['customerId'])) {
            $pdo->prepare('UPDATE Customer SET lifetimeSpendCents = MAX(0, lifetimeSpendCents - ?), pointsBalance = MAX(0, pointsBalance - ?) WHERE id = ?')
                ->execute([(int)$sale['totalCents'], (int)$sale['pointsEarned'], $sale['customerId']]);
        }
        $pdo->commit();
        jsonOut(['ok' => true, 'refundCents' => $refundTotal, 'authorizedBy' => $authUser['name']]);
    } catch (Throwable $e) {
        $pdo->rollBack();
        jsonOut(['error' => $e->getMessage()], 500);
    }
}

if ($route === 'loyalty/customers' && $method === 'GET') {
    requireAuth($pdo);
    $custs = $pdo->query('SELECT * FROM Customer WHERE active = 1 ORDER BY createdAt DESC LIMIT 200')->fetchAll();
    foreach ($custs as &$c) {
        $st = $pdo->prepare('SELECT * FROM LoyaltyCard WHERE customerId = ? LIMIT 1');
        $st->execute([$c['id']]);
        $card = $st->fetch();
        $c['loyaltyCard'] = $card ? ['id' => $card['id'], 'qrToken' => $card['qrToken'], 'cardType' => $card['cardType'], 'blocked' => (bool)$card['blocked']] : null;
        $c['pointsBalance'] = (int)$c['pointsBalance'];
        $c['lifetimeSpendCents'] = (int)$c['lifetimeSpendCents'];
        $c['wholesaleBenefits'] = [];
    }
    $tiers = $pdo->query('SELECT * FROM WholesaleTier WHERE active = 1 ORDER BY minLifetimeSpendCents ASC')->fetchAll();
    foreach ($tiers as &$t) { $t['minLifetimeSpendCents'] = (int)$t['minLifetimeSpendCents']; $t['discountPercent'] = (float)$t['discountPercent']; $t['benefitValidityDays'] = (int)$t['benefitValidityDays']; }
    jsonOut(['customers' => $custs, 'tiers' => $tiers]);
}

if ($route === 'loyalty/customers' && $method === 'POST') {
    $actor = requireAuth($pdo, ['ADMIN', 'MANAGER', 'CASHIER']);
    $type = strtoupper((string)($body['customerType'] ?? 'RETAIL')) === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
    $phone = preg_replace('/\D+/', '', (string)($body['phone'] ?? ''));
    if (strlen($phone) < 10) jsonOut(['error' => 'Ingresa un WhatsApp válido de 10 dígitos.'], 400);
    $cid = uid();
    $token = 'QRP-' . strtoupper(bin2hex(random_bytes(12)));
    $pdo->prepare('INSERT INTO Customer (id, customerType, fullName, phone, email, rfc, businessName, lifetimeSpendCents, pointsBalance, active, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?)')
        ->execute([$cid, $type, trim((string)($body['fullName'] ?? '')), $phone, $body['email'] ?: null, $body['rfc'] ?: null, $body['businessName'] ?: null, nowIso()]);
    $pdo->prepare('INSERT INTO LoyaltyCard (id, customerId, qrToken, cardType, blocked, issuedAt) VALUES (?, ?, ?, ?, 0, ?)')
        ->execute([uid(), $cid, $token, $type, nowIso()]);
    $waPhone = strlen($phone) === 10 ? "52{$phone}" : $phone;
    $msg = rawurlencode("Hola {$body['fullName']}, tu tarjeta digital de Perfu María está lista ({$token}).");
    jsonOut(['ok' => true, 'whatsappUrl' => "https://wa.me/{$waPhone}?text={$msg}"], 201);
}

if (preg_match('#^loyalty/cards/([^/]+)/block$#', $route, $m) && $method === 'POST') {
    requireAuth($pdo, ['ADMIN', 'MANAGER']);
    $pdo->prepare('UPDATE LoyaltyCard SET blocked = ? WHERE id = ?')->execute([!empty($body['blocked']) ? 1 : 0, $m[1]]);
    jsonOut(['ok' => true]);
}

if (preg_match('#^store/card/(.+)$#', $route, $m) && $method === 'GET') {
    $st = $pdo->prepare('SELECT lc.*, c.fullName, c.pointsBalance, c.lifetimeSpendCents FROM LoyaltyCard lc JOIN Customer c ON c.id = lc.customerId WHERE lc.qrToken = ? LIMIT 1');
    $st->execute([strtoupper(trim($m[1]))]);
    $row = $st->fetch();
    if (!$row) jsonOut(['error' => 'Tarjeta no encontrada.'], 404);
    jsonOut([
        'cardType' => $row['cardType'], 'blocked' => (bool)$row['blocked'], 'qrToken' => $row['qrToken'],
        'customerFirstName' => explode(' ', trim((string)$row['fullName']))[0],
        'pointsBalance' => (int)$row['pointsBalance'], 'lifetimeSpendCents' => (int)$row['lifetimeSpendCents'],
        'nextTier' => null, 'availableBenefits' => [],
    ]);
}

if ($route === 'store/checkout' && $method === 'POST') {
    if (empty($body['privacyConsent'])) jsonOut(['error' => 'Acepta el Aviso de Privacidad.'], 400);
    $lines = (array)($body['lines'] ?? []);
    if (!$lines) jsonOut(['error' => 'Tu carrito está vacío.'], 400);

    $pdo->beginTransaction();
    try {
        $tot = 0;
        foreach ($lines as $l) {
            $qty = max(1, (int)($l['quantity'] ?? 1));
            $st = $pdo->prepare('SELECT id, name, priceCents, stockOnHand FROM Product WHERE id = ? AND active = 1');
            $st->execute([$l['productId']]);
            $prod = $st->fetch();
            if (!$prod || (int)$prod['stockOnHand'] < $qty) {
                throw new RuntimeException('Existencia insuficiente para uno de los perfumes seleccionados.');
            }
            $tot += (int)$prod['priceCents'] * $qty;
            if (!empty($body['testPaymentApproved'])) {
                $pdo->prepare('UPDATE Product SET stockOnHand = stockOnHand - ?, updatedAt = ? WHERE id = ?')
                    ->execute([$qty, nowIso(), $prod['id']]);
            }
        }
        $oid = uid();
        $status = !empty($body['testPaymentApproved']) ? 'PAID' : 'PENDING_PAYMENT';
        $pdo->prepare('INSERT INTO WebOrder (id, customerName, customerEmail, customerPhone, shippingAddress, shippingPostalCode, totalCents, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([
                $oid, trim((string)$body['customerName']), trim((string)$body['customerEmail']),
                trim((string)$body['customerPhone']), trim((string)$body['shippingAddress']),
                trim((string)$body['shippingPostalCode']), $tot, $status, nowIso(),
            ]);
        $pdo->commit();
        jsonOut(['ok' => true, 'id' => $oid, 'folio' => strtoupper(substr($oid, -8)), 'totalCents' => $tot, 'status' => $status], 201);
    } catch (Throwable $e) {
        $pdo->rollBack();
        jsonOut(['error' => $e->getMessage()], 409);
    }
}

if ($route === 'admin/orders' && $method === 'GET') {
    requireAuth($pdo, ['ADMIN', 'MANAGER', 'AUDITOR']);
    jsonOut(['orders' => $pdo->query('SELECT * FROM WebOrder ORDER BY createdAt DESC LIMIT 100')->fetchAll()]);
}

if (preg_match('#^store/orders/track/([A-Za-z0-9_-]+)$#', $route, $m) && $method === 'GET') {
    $folio = strtoupper(ltrim(trim($m[1]), '#'));
    $rows = $pdo->query('SELECT id, customerName, shippingPostalCode, totalCents, status, createdAt FROM WebOrder ORDER BY createdAt DESC LIMIT 500')->fetchAll();
    foreach ($rows as $o) {
        $f = strtoupper(substr((string)$o['id'], -8));
        if ($f === $folio || strtoupper((string)$o['id']) === $folio) {
            jsonOut([
                'folio' => $f,
                'customerFirstName' => explode(' ', trim((string)$o['customerName']))[0],
                'shippingPostalCode' => $o['shippingPostalCode'],
                'totalCents' => (int)$o['totalCents'],
                'status' => $o['status'],
                'createdAt' => $o['createdAt'],
            ]);
        }
    }
    jsonOut(['error' => "No encontramos ningún pedido con el folio #{$folio}."], 404);
}

if (preg_match('#^admin/orders/([^/]+)/status$#', $route, $m) && $method === 'POST') {
    requireAuth($pdo, ['ADMIN', 'MANAGER']);
    $status = strtoupper((string)($body['status'] ?? ''));
    if (!in_array($status, ['PAID', 'PREPARING', 'SHIPPED', 'FULFILLED', 'CANCELLED'], true)) {
        jsonOut(['error' => 'Estado de pedido no válido.'], 400);
    }
    $pdo->prepare('UPDATE WebOrder SET status = ? WHERE id = ?')->execute([$status, $m[1]]);
    jsonOut(['ok' => true, 'status' => $status]);
}

if (preg_match('#^admin/orders/([^/]+)/cancel$#', $route, $m) && $method === 'POST') {
    requireAuth($pdo, ['ADMIN', 'MANAGER']);
    $pdo->prepare('UPDATE WebOrder SET status = "CANCELLED" WHERE id = ?')->execute([$m[1]]);
    jsonOut(['ok' => true]);
}

if (($route === 'dashboard/summary' || $route === 'dashboard/executive') && $method === 'GET') {
    requireAuth($pdo);
    $range = strtolower((string)($_GET['range'] ?? 'all'));
    $from = $range === 'today' ? gmdate('Y-m-d\T00:00:00\Z') : ($range === '7d' ? gmdate('Y-m-d\T00:00:00\Z', strtotime('-6 days')) : ($range === '30d' ? gmdate('Y-m-d\T00:00:00\Z', strtotime('-29 days')) : null));
    $sales = $from
        ? (function() use ($pdo, $from) { $s = $pdo->prepare('SELECT * FROM Sale WHERE createdAt >= ?'); $s->execute([$from]); return $s->fetchAll(); })()
        : $pdo->query('SELECT * FROM Sale')->fetchAll();

    $netSales = 0; $cash = 0; $card = 0; $trans = 0; $cost = 0; $essG = 0; $perfG = 0;
    foreach ($sales as $s) {
        $netSales += (int)$s['totalCents'];
        $cash += (int)$s['cashPaidCents'];
        $card += (int)$s['cardPaidCents'];
        $trans += (int)$s['transferPaidCents'];
    }
    $prods = $pdo->query('SELECT * FROM Product WHERE active = 1')->fetchAll();
    $mats = $pdo->query('SELECT * FROM RawMaterial WHERE active = 1')->fetchAll();
    $val = 0; $pieces = 0; $urgent = []; $outCnt = 0; $critCnt = 0;
    foreach ($prods as $p) {
        $val += (int)$p['stockOnHand'] * (int)$p['costCents'];
        $pieces += (int)$p['stockOnHand'];
        if ((int)$p['stockOnHand'] <= (int)$p['lowStockAt']) {
            if ((int)$p['stockOnHand'] <= 0) $outCnt++; else $critCnt++;
            $urgent[] = ['id' => $p['id'], 'name' => $p['name'], 'category' => 'Perfume', 'stock' => (int)$p['stockOnHand'], 'minStock' => (int)$p['lowStockAt'], 'unit' => 'pz', 'urgent' => (int)$p['stockOnHand'] <= 0];
        }
    }
    foreach ($mats as $m) {
        $val += (int)round((float)$m['stockOnHand'] * (int)$m['costPerUnitCents']);
        if ((float)$m['stockOnHand'] <= (float)$m['minStock']) {
            if ((float)$m['stockOnHand'] <= 0) $outCnt++; else $critCnt++;
            $urgent[] = ['id' => $m['id'], 'name' => $m['name'], 'category' => $m['materialType'], 'stock' => (float)$m['stockOnHand'], 'minStock' => (float)$m['minStock'], 'unit' => $m['unitOfMeasure'] === 'GRAM' ? 'g' : 'pz', 'urgent' => (float)$m['stockOnHand'] <= 0];
        }
    }
    $custCnt = (int)$pdo->query('SELECT COUNT(*) FROM Customer WHERE active = 1')->fetchColumn();
    $ptsCirc = (int)$pdo->query('SELECT COALESCE(SUM(pointsBalance),0) FROM Customer WHERE active = 1')->fetchColumn();
    $pendOrd = (int)$pdo->query('SELECT COUNT(*) FROM WebOrder WHERE status = "PENDING_PAYMENT"')->fetchColumn();
    jsonOut([
        'range' => $range, 'updatedAt' => nowIso(), 'netSalesCents' => $netSales, 'salesCount' => count($sales),
        'avgTicketCents' => count($sales) ? (int)round($netSales / count($sales)) : 0, 'todaySalesCents' => $netSales,
        'refundsCents' => 0, 'productionCostCents' => $cost, 'cashExpensesCents' => 0, 'estimatedGrossProfitCents' => $netSales - $cost,
        'essenceGramsUsed' => $essG, 'perfumolGramsUsed' => $perfG, 'inventoryValuationCents' => $val,
        'inventoryPiecesCount' => $pieces, 'avgMarginPercent' => 49, 'outOfStockCount' => $outCnt, 'criticalCount' => $critCnt,
        'urgentItems' => array_slice($urgent, 0, 8), 'pendingOrdersCount' => $pendOrd,
        'loyalty' => ['enrolledCustomers' => $custCnt, 'pointsCirculating' => $ptsCirc, 'pointsRedeemed' => 0, 'recurringCustomers' => 0],
        'paymentBreakdown' => ['cashCents' => $cash, 'cardCents' => $card, 'transferCents' => $trans],
        'salesTrend' => [],
        'salesTodayCents' => $netSales, 'essenceGramsToday' => 0, 'perfumolGramsToday' => 0, 'alertsCount' => count($urgent),
        'lowRawMaterials' => [], 'lowProducts' => [],
    ]);
}

if ($route === 'admin/backup' && $method === 'GET') {
    requireAuth($pdo, ['ADMIN']);
    header('Content-Disposition: attachment; filename="respaldo-perfu-maria-' . gmdate('Ymd') . '.json"');
    jsonOut([
        'exportedAt' => nowIso(),
        'products' => $pdo->query('SELECT * FROM Product')->fetchAll(),
        'rawMaterials' => $pdo->query('SELECT * FROM RawMaterial')->fetchAll(),
        'customers' => $pdo->query('SELECT * FROM Customer')->fetchAll(),
        'sales' => $pdo->query('SELECT * FROM Sale ORDER BY createdAt DESC LIMIT 500')->fetchAll(),
    ]);
}

jsonOut(['error' => 'Ruta no encontrada.'], 404);

// ============================================================================
// HELPERS Y SEMILLA INICIAL (Perfu María - 12 Perfumes + 12 Esencias)
// ============================================================================
function castProduct(array $p): array {
    return [
        'id' => $p['id'], 'sku' => $p['sku'], 'barcode' => $p['barcode'], 'name' => $p['name'],
        'brand' => $p['brand'], 'fragrance' => $p['fragrance'], 'presentation' => $p['presentation'],
        'volumeMl' => (int)$p['volumeMl'], 'imageUrl' => $p['imageUrl'],
        'priceCents' => (int)$p['priceCents'], 'refillPriceCents' => $p['refillPriceCents'] !== null ? (int)$p['refillPriceCents'] : null,
        'costCents' => (int)$p['costCents'], 'stockOnHand' => (int)$p['stockOnHand'], 'lowStockAt' => (int)$p['lowStockAt'],
        'containsAlcohol' => (bool)$p['containsAlcohol'], 'allowsRefill' => (bool)$p['allowsRefill'],
    ];
}

function castMaterial(array $m): array {
    return [
        'id' => $m['id'], 'internalCode' => $m['internalCode'], 'barcode' => $m['barcode'], 'name' => $m['name'],
        'materialType' => $m['materialType'], 'unitOfMeasure' => $m['unitOfMeasure'],
        'densityGPerMl' => (float)$m['densityGPerMl'], 'costPerUnitCents' => (int)$m['costPerUnitCents'],
        'stockOnHand' => (float)$m['stockOnHand'], 'minStock' => (float)$m['minStock'], 'supplierName' => $m['supplierName'],
    ];
}

function deductRaw(PDO $pdo, string $matId, float $qty, string $actorId, string $note): void {
    $st = $pdo->prepare('SELECT name, stockOnHand FROM RawMaterial WHERE id = ? AND active = 1');
    $st->execute([$matId]);
    $m = $st->fetch();
    if (!$m || (float)$m['stockOnHand'] < $qty) throw new RuntimeException('Existencia insuficiente de insumos.');
    $prev = (float)$m['stockOnHand'];
    $next = $prev - $qty;
    $pdo->prepare('UPDATE RawMaterial SET stockOnHand = ?, updatedAt = ? WHERE id = ?')->execute([$next, nowIso(), $matId]);
    $pdo->prepare('INSERT INTO RawMaterialMovement (id, rawMaterialId, actorId, movementType, previousStock, quantityDelta, resultingStock, note, createdAt) VALUES (?, ?, ?, "SALE_PREPARATION", ?, ?, ?, ?, ?)')
        ->execute([uid(), $matId, $actorId, $prev, -$qty, $next, $note, nowIso()]);
}

function initSchemaAndSeed(PDO $pdo): void {
    $pdo->exec('
        CREATE TABLE IF NOT EXISTS AppSequence (name TEXT PRIMARY KEY, val INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS User (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, passwordHash TEXT NOT NULL, role TEXT NOT NULL, disabled INTEGER DEFAULT 0, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS UserSession (id TEXT PRIMARY KEY, userId TEXT NOT NULL, tokenHash TEXT UNIQUE NOT NULL, ipAddress TEXT, expiresAt TEXT NOT NULL, revokedAt TEXT, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS SecurityEvent (id TEXT PRIMARY KEY, eventType TEXT NOT NULL, email TEXT, actorId TEXT, ipAddress TEXT, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS AuditEvent (id TEXT PRIMARY KEY, actorId TEXT, action TEXT NOT NULL, entityType TEXT NOT NULL, entityId TEXT, details TEXT, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS Product (id TEXT PRIMARY KEY, sku TEXT UNIQUE NOT NULL, barcode TEXT UNIQUE, name TEXT NOT NULL, brand TEXT NOT NULL, fragrance TEXT NOT NULL, presentation TEXT NOT NULL, volumeMl INTEGER, imageUrl TEXT, priceCents INTEGER NOT NULL, refillPriceCents INTEGER, costCents INTEGER NOT NULL, stockOnHand INTEGER DEFAULT 0, lowStockAt INTEGER DEFAULT 2, containsAlcohol INTEGER DEFAULT 1, allowsRefill INTEGER DEFAULT 1, active INTEGER DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS RawMaterial (id TEXT PRIMARY KEY, internalCode TEXT UNIQUE NOT NULL, barcode TEXT UNIQUE, name TEXT NOT NULL, materialType TEXT NOT NULL, unitOfMeasure TEXT NOT NULL, densityGPerMl REAL DEFAULT 0.9, costPerUnitCents INTEGER DEFAULT 0, stockOnHand REAL DEFAULT 0, minStock REAL DEFAULT 0, supplierName TEXT DEFAULT "", active INTEGER DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS RawMaterialMovement (id TEXT PRIMARY KEY, rawMaterialId TEXT NOT NULL, actorId TEXT, movementType TEXT NOT NULL, previousStock REAL NOT NULL, quantityDelta REAL NOT NULL, resultingStock REAL NOT NULL, note TEXT NOT NULL, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS ProductFormula (id TEXT PRIMARY KEY, productId TEXT NOT NULL, version INTEGER DEFAULT 1, baseVolumeMl INTEGER NOT NULL, essenceMaterialId TEXT NOT NULL, essenceGrams REAL NOT NULL, perfumolMaterialId TEXT NOT NULL, perfumolGrams REAL NOT NULL, containerMaterialId TEXT, active INTEGER DEFAULT 1, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS StockMovement (id TEXT PRIMARY KEY, productId TEXT NOT NULL, actorId TEXT, type TEXT NOT NULL, quantity INTEGER NOT NULL, note TEXT NOT NULL, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS CashRegister (id TEXT PRIMARY KEY, openingCents INTEGER NOT NULL, closingCents INTEGER, refundCents INTEGER DEFAULT 0, openedAt TEXT NOT NULL, closedAt TEXT, openedById TEXT NOT NULL, closedById TEXT);
        CREATE TABLE IF NOT EXISTS CashMovement (id TEXT PRIMARY KEY, registerId TEXT NOT NULL, actorId TEXT NOT NULL, movementType TEXT NOT NULL, amountCents INTEGER NOT NULL, reason TEXT NOT NULL, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS Sale (id TEXT PRIMARY KEY, idempotencyKey TEXT UNIQUE NOT NULL, receiptNumber INTEGER NOT NULL, cashierId TEXT NOT NULL, registerId TEXT NOT NULL, customerId TEXT, subtotalCents INTEGER NOT NULL, discountCents INTEGER DEFAULT 0, totalCents INTEGER NOT NULL, paymentMethod TEXT DEFAULT "CASH", cashPaidCents INTEGER DEFAULT 0, cardPaidCents INTEGER DEFAULT 0, transferPaidCents INTEGER DEFAULT 0, cashReceivedCents INTEGER DEFAULT 0, changeGivenCents INTEGER DEFAULT 0, pointsEarned INTEGER DEFAULT 0, pointsRedeemed INTEGER DEFAULT 0, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS SaleLine (id TEXT PRIMARY KEY, saleId TEXT NOT NULL, productId TEXT, itemLabel TEXT, quantity INTEGER NOT NULL, unitPriceCents INTEGER NOT NULL, lineTotalCents INTEGER NOT NULL, returnedQuantity INTEGER DEFAULT 0, serviceMode TEXT DEFAULT "WITH_CONTAINER", volumeMl INTEGER, essenceGramsUsed REAL DEFAULT 0, perfumolGramsUsed REAL DEFAULT 0, productionCostCents INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS Customer (id TEXT PRIMARY KEY, customerType TEXT DEFAULT "RETAIL", fullName TEXT NOT NULL, phone TEXT NOT NULL, email TEXT, rfc TEXT, businessName TEXT, lifetimeSpendCents INTEGER DEFAULT 0, pointsBalance INTEGER DEFAULT 0, active INTEGER DEFAULT 1, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS LoyaltyCard (id TEXT PRIMARY KEY, customerId TEXT UNIQUE NOT NULL, qrToken TEXT UNIQUE NOT NULL, cardType TEXT NOT NULL, blocked INTEGER DEFAULT 0, issuedAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS WholesaleTier (id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, minLifetimeSpendCents INTEGER NOT NULL, discountPercent REAL NOT NULL, benefitValidityDays INTEGER DEFAULT 90, active INTEGER DEFAULT 1);
        CREATE TABLE IF NOT EXISTS WholesaleBenefit (id TEXT PRIMARY KEY, customerId TEXT NOT NULL, tierId TEXT NOT NULL, discountPercent REAL NOT NULL, status TEXT DEFAULT "AVAILABLE", expiresAt TEXT NOT NULL, createdAt TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS WebOrder (id TEXT PRIMARY KEY, customerName TEXT NOT NULL, customerEmail TEXT NOT NULL, customerPhone TEXT NOT NULL, shippingAddress TEXT NOT NULL, shippingPostalCode TEXT NOT NULL, totalCents INTEGER NOT NULL, status TEXT DEFAULT "PENDING_PAYMENT", createdAt TEXT NOT NULL);
    ');

    if ((int)$pdo->query('SELECT COUNT(*) FROM AppSequence')->fetchColumn() === 0) {
        $pdo->exec("INSERT INTO AppSequence VALUES ('product_barcode_seq', 100), ('raw_material_code_seq', 25), ('receipt_seq', 1000)");
    }

    if ((int)$pdo->query('SELECT COUNT(*) FROM User')->fetchColumn() === 0) {
        $pdo->prepare('INSERT INTO User (id, email, name, passwordHash, role, disabled, createdAt) VALUES (?, ?, ?, ?, "ADMIN", 0, ?)')
            ->execute(['user-admin', 'admin@local.test', 'Administración Perfu María', password_hash('7aBGHeeeooOL8oApKHGGQ7bBAMOrzOam', PASSWORD_BCRYPT), nowIso()]);
    }

    if ((int)$pdo->query('SELECT COUNT(*) FROM WholesaleTier')->fetchColumn() === 0) {
        $pdo->exec("INSERT INTO WholesaleTier VALUES
            ('tier-bronce','Bronce',200000,10,90,1),
            ('tier-plata','Plata',500000,20,90,1),
            ('tier-oro','Oro',1000000,30,90,1),
            ('tier-platino','Platino',2000000,35,90,1)");
    }

    if ((int)$pdo->query('SELECT COUNT(*) FROM Product')->fetchColumn() === 0) {
        $now = nowIso();
        $products = [
            ['prod-val-bir','VAL-BIR-100','Valentino Uomo Born In Roma','Valentino','Amaderada Aromática','100 ml · Perfume 30%',100,'/images/perfumes/perfume_valentino.jpg',38500,34000,14500,15],
            ['prod-dior-elx','DIOR-SAU-ELX','Christian Dior Sauvage Elixir','Dior','Especiada Amaderada','100 ml · Elixir 45-50%',100,'/images/perfumes/perfume_sauvage_elixir.jpg',49000,44500,21000,10],
            ['prod-miss-dior','DIOR-MISS-100','Dior Miss Dior Eau De Parfum','Dior','Floral Fresca','100 ml · Perfume 30%',100,'/images/perfumes/perfume_miss_dior.jpg',38500,34000,14500,12],
            ['prod-ysl-myslf','YSL-MYSLF-100','Yves Saint Laurent Myslf EDP','Yves Saint Laurent','Floral Amaderada','100 ml · Perfume 30%',100,'/images/perfumes/perfume_ysl_myslf.jpg',38500,34000,14500,18],
            ['prod-jpg-lebeau','JPG-LEBEAU-100','Jean Paul Gaultier Le Beau EDT','Jean Paul Gaultier','Amaderada Fresca','100 ml · Perfume 30%',100,'/images/perfumes/perfume_jpg_lebeau.jpg',38500,34000,14500,20],
            ['prod-dior-edp','DIOR-SAU-EDP','Sauvage By Christian Dior EDP','Dior','Ámbar Fougère','100 ml · Perfume 30%',100,'/images/perfumes/perfume_sauvage_edp.jpg',38500,34000,14500,14],
            ['prod-arm-elx','ARM-ADG-ELX','Acqua Di Giò Elixir Giorgio Armani','Giorgio Armani','Aromática Amaderada','100 ml · Elixir 45-50%',100,'/images/perfumes/perfume_acqua_elixir.jpg',49000,44500,21000,14],
            ['prod-ver-eros','VER-EROS-100','Versace Eros Eau De Toilette','Versace','Aromática Fougère','100 ml · Perfume 30%',100,'/images/perfumes/perfume_versace_eros.jpg',38500,34000,14500,22],
            ['prod-jpg-lme','JPG-LEMALE-100','Jean Paul Gaultier Le Male Elixir','Jean Paul Gaultier','Ámbar Aromática','100 ml · Elixir 45-50%',100,'/images/perfumes/perfume_jpg_lemale_elixir.jpg',49000,44500,21000,16],
            ['prod-arm-pro','ARM-ADG-PRO','Giorgio Armani Acqua Di Giò Profondo','Giorgio Armani','Marina Aromática','100 ml · Perfume 30%',100,'/images/perfumes/perfume_sauvage_edp.jpg',38500,34000,14500,13],
            ['prod-dg-lbsv','DG-LBSV-100','Dolce & Gabbana Light Blue Summer Vibes','Dolce & Gabbana','Cítrica Amaderada','100 ml · Perfume 30%',100,'/images/perfumes/perfume_miss_dior.jpg',38500,34000,14500,17],
            ['prod-val-biri','VAL-BIRI-100','Valentino Born In Roma Intense','Valentino','Ámbar Vainilla','100 ml · Elixir 45-50%',100,'/images/perfumes/perfume_valentino.jpg',49000,44500,21000,15],
        ];
        $st = $pdo->prepare('INSERT INTO Product (id, sku, name, brand, fragrance, presentation, volumeMl, imageUrl, priceCents, refillPriceCents, costCents, stockOnHand, lowStockAt, containsAlcohol, allowsRefill, active, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 3, 1, 1, 1, ?, ?)');
        foreach ($products as $p) $st->execute([...$p, $now, $now]);

        $mats = [
            ['mat-perfumol-main','MAT-000010','Perfumol Base Fijadora','PERFUMOL','GRAM',85,15000,1500],
            ['mat-env-60','ENV-000011','Envase Vidrio 60 ml con Atomizador','CONTAINER','PIECE',3200,90,15],
            ['mat-env-100','ENV-000012','Envase Vidrio 100 ml con Atomizador','CONTAINER','PIECE',3800,180,25],
            ['mat-env-125','ENV-000013','Envase Vidrio 125 ml con Atomizador','CONTAINER','PIECE',4200,100,15],
            ['ese-val-bir','ESE-000010','Esencia Valentino Born In Roma','ESSENCE','GRAM',480,1800,250],
            ['ese-dior-elx','ESE-000011','Esencia Dior Sauvage Elixir','ESSENCE','GRAM',620,1400,200],
            ['ese-miss-dior','ESE-000012','Esencia Miss Dior EDP','ESSENCE','GRAM',540,1600,250],
            ['ese-ysl-myslf','ESE-000013','Esencia YSL Myslf EDP','ESSENCE','GRAM',490,2000,250],
            ['ese-jpg-lebeau','ESE-000014','Esencia JPG Le Beau EDT','ESSENCE','GRAM',420,2200,300],
            ['ese-dior-edp','ESE-000015','Esencia Dior Sauvage EDP','ESSENCE','GRAM',560,1900,250],
            ['ese-arm-elx','ESE-000016','Esencia Acqua Di Giò Elixir','ESSENCE','GRAM',510,1700,250],
            ['ese-ver-eros','ESE-000017','Esencia Versace Eros EDT','ESSENCE','GRAM',430,2400,300],
            ['ese-jpg-lme','ESE-000018','Esencia JPG Le Male Elixir','ESSENCE','GRAM',460,1850,250],
            ['ese-arm-pro','ESE-000019','Esencia Acqua Di Giò Profondo','ESSENCE','GRAM',520,1650,250],
            ['ese-dg-lbsv','ESE-000020','Esencia Light Blue Summer Vibes','ESSENCE','GRAM',450,1950,250],
            ['ese-val-biri','ESE-000021','Esencia Valentino Born In Roma Intense','ESSENCE','GRAM',500,1750,250],
        ];
        $mst = $pdo->prepare('INSERT INTO RawMaterial (id, internalCode, barcode, name, materialType, unitOfMeasure, costPerUnitCents, stockOnHand, minStock, active, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)');
        foreach ($mats as $m) $mst->execute([$m[0], $m[1], $m[1], $m[2], $m[3], $m[4], $m[5], $m[6], $m[7], $now, $now]);
    }

    // Migración única a precios oficiales Perfu María (Perfume 30% $385 / Elixir 45-50% $490 en 100 ml)
    $migrated = $pdo->query("SELECT val FROM AppSequence WHERE name = 'official_prices_v1'")->fetchColumn();
    if (!$migrated) {
        $elixirIds = ['prod-dior-elx', 'prod-arm-elx', 'prod-jpg-lme', 'prod-val-biri'];
        $pdo->exec("UPDATE Product SET priceCents = 38500, refillPriceCents = 34000, costCents = 14500, presentation = '100 ml · Perfume 30%', volumeMl = 100 WHERE id LIKE 'prod-%'");
        $stElx = $pdo->prepare("UPDATE Product SET priceCents = 49000, refillPriceCents = 44500, costCents = 21000, presentation = '100 ml · Elixir 45-50%', volumeMl = 100 WHERE id = ?");
        foreach ($elixirIds as $eid) $stElx->execute([$eid]);
        $pdo->exec("INSERT OR REPLACE INTO AppSequence (name, val) VALUES ('official_prices_v1', 1)");
    }
}
