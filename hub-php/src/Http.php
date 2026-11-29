<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/**
 * The one outbound HTTP client of the hub (Stripe, Google, Apple, the home
 * hub). Uses cURL when available, which almost every host has, and falls
 * back to PHP streams (needs `allow_url_fopen`).
 */
final class Http
{
    /** @return array{0:int, 1:string} status (0 = unreachable) and body */
    public static function request(string $method, string $url, array $headers = [], string $body = '', int $timeout = 10): array
    {
        if (!preg_match('#^https?://#i', $url)) {
            return [0, ''];
        }
        if (function_exists('curl_init')) {
            $ch = curl_init($url);
            curl_setopt_array($ch, [
                CURLOPT_CUSTOMREQUEST => $method,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => $timeout,
                CURLOPT_CONNECTTIMEOUT => min(5, $timeout),
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            ] + ($method === 'GET' ? [] : [CURLOPT_POSTFIELDS => $body]));
            $res = curl_exec($ch);
            $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            // No curl_close(): it does nothing since PHP 8.0 and is deprecated in 8.5 (a warning on every request).
            return [is_string($res) ? $status : 0, is_string($res) ? $res : ''];
        }
        $ctx = stream_context_create(['http' => ['method' => $method, 'header' => implode("\r\n", $headers), 'content' => $body, 'timeout' => $timeout, 'ignore_errors' => true, 'follow_location' => 0]]);
        $res = @file_get_contents($url, false, $ctx);
        // $http_response_header is deprecated in PHP 8.5; its replacement exists from 8.4.
        $first = function_exists('http_get_last_response_headers') ? (http_get_last_response_headers()[0] ?? '') : ($http_response_header[0] ?? '');
        $status = preg_match('#^HTTP/\S+ (\d{3})#', $first, $m) ? (int) $m[1] : 0;
        return [is_string($res) ? $status : 0, is_string($res) ? $res : ''];
    }

    /** @return array{0:int, 1:array} status and decoded JSON (empty array if not JSON) */
    public static function json(string $method, string $url, array $headers = [], string $body = '', int $timeout = 10): array
    {
        [$status, $raw] = self::request($method, $url, $headers, $body, $timeout);
        $j = json_decode($raw, true);
        return [$status, is_array($j) ? $j : []];
    }
}
