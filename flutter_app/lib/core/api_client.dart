import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';

class ApiClient {
  ApiClient(this.baseUrl);

  final String baseUrl;
  final SupabaseClient _supabase = Supabase.instance.client;
  String? roleAssignmentId;

  Future<dynamic> get(String path, {Map<String, String>? query}) async {
    final uri = _uri(path, query: query);
    final response = await http.get(uri, headers: await _headers());
    return _decode(response);
  }

  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    final response = await http.post(
      _uri(path),
      headers: await _headers(),
      body: jsonEncode(body),
    );
    return _decode(response);
  }

  Future<dynamic> patch(String path, Map<String, dynamic> body) async {
    final response = await http.patch(
      _uri(path),
      headers: await _headers(),
      body: jsonEncode(body),
    );
    return _decode(response);
  }

  Uri _uri(String path, {Map<String, String>? query}) {
    final base = Uri.parse(baseUrl.trim());
    final basePath = base.path.replaceFirst(RegExp(r'/+$'), '');
    final apiPath = basePath.endsWith('/api') ? basePath : '$basePath/api';
    return base.replace(path: '$apiPath$path', queryParameters: query);
  }

  Future<Map<String, String>> _headers() async {
    final token = _supabase.auth.currentSession?.accessToken;
    if (token == null) throw StateError('Sign in to continue.');
    return {
      'Authorization': 'Bearer $token',
      'Content-Type': 'application/json',
      if (roleAssignmentId != null) 'X-EduTrack-Role-Id': roleAssignmentId!,
    };
  }

  dynamic _decode(http.Response response) {
    final body = response.body.isEmpty ? <String, dynamic>{} : jsonDecode(response.body);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ApiException(body is Map ? '${body['error'] ?? 'Request failed'}' : 'Request failed');
    }
    return body;
  }
}

class ApiException implements Exception {
  const ApiException(this.message);

  final String message;

  @override
  String toString() => message;
}
