import 'package:flutter/material.dart';

import '../../core/api_client.dart';

class TimetableScreen extends StatefulWidget {
  const TimetableScreen({required this.api, required this.role, super.key});

  final ApiClient api;
  final String role;

  @override
  State<TimetableScreen> createState() => _TimetableScreenState();
}

class _TimetableScreenState extends State<TimetableScreen> {
  List<Map<String, dynamic>> _items = [];
  String? _error;
  bool _loading = true;

  bool get _canManage => widget.role == 'university_admin' || widget.role == 'principal' || widget.role == 'hod';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final result = await widget.api.get('/timetable') as Map<String, dynamic>;
      _items = List<Map<String, dynamic>>.from(result['timetable'] as List);
    } catch (error) {
      _error = '$error';
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _add() async {
    final changed = await showDialog<bool>(
      context: context,
      builder: (context) => _TimetableDialog(api: widget.api),
    );
    if (changed == true) await _load();
  }

  @override
  Widget build(BuildContext context) => ListView(
        padding: const EdgeInsets.all(24),
        children: [
          Row(
            children: [
              Expanded(child: Text('Faculty timetable', style: Theme.of(context).textTheme.headlineSmall)),
              if (_canManage) FilledButton.icon(onPressed: _add, icon: const Icon(Icons.add), label: const Text('Add lecture')),
            ],
          ),
          const SizedBox(height: 16),
          if (_loading) const LinearProgressIndicator(),
          if (_error != null) Text(_error!, style: const TextStyle(color: Colors.redAccent)),
          if (!_loading && _items.isEmpty && _error == null) const Text('No timetable lectures are configured.'),
          ..._items.map((item) {
            final classInfo = item['classes'] as Map<String, dynamic>;
            final subject = item['subjects'] as Map<String, dynamic>;
            final facultyInfo = item['faculty'] as Map<String, dynamic>;
            final profile = facultyInfo['profiles'] as Map<String, dynamic>;
            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                leading: CircleAvatar(child: Text('${item['lecture_number']}')),
                title: Text('${subject['code']} · ${subject['name']}'),
                subtitle: Text('${_weekday(item['weekday'] as int)} · ${item['start_time']}–${item['end_time']} · '
                    '${classInfo['name']} Sem ${classInfo['semester']} ${classInfo['division']} · ${profile['full_name']}'),
                trailing: item['room'] == null ? null : Text('${item['room']}'),
              ),
            );
          }),
        ],
      );

  String _weekday(int day) => const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][day - 1];
}

class _TimetableDialog extends StatefulWidget {
  const _TimetableDialog({required this.api});

  final ApiClient api;

  @override
  State<_TimetableDialog> createState() => _TimetableDialogState();
}

class _TimetableDialogState extends State<_TimetableDialog> {
  List<Map<String, dynamic>> _classes = [];
  List<Map<String, dynamic>> _subjects = [];
  List<Map<String, dynamic>> _faculty = [];
  String? _classId;
  String? _subjectId;
  String? _facultyId;
  int _weekday = 1;
  final _lecture = TextEditingController(text: '1');
  final _start = TextEditingController(text: '09:00');
  final _end = TextEditingController(text: '10:00');
  final _room = TextEditingController();
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _loadOptions();
  }

  Future<void> _loadOptions() async {
    try {
      final values = await Future.wait([
        widget.api.get('/classes'),
        widget.api.get('/subjects'),
        widget.api.get('/faculty'),
      ]);
      _classes = List<Map<String, dynamic>>.from(values[0]['classes'] as List);
      _subjects = List<Map<String, dynamic>>.from(values[1]['subjects'] as List);
      _faculty = List<Map<String, dynamic>>.from(values[2]['faculty'] as List);
      _classId = _classes.isEmpty ? null : _classes.first['id'] as String;
      _subjectId = _subjects.isEmpty ? null : _subjects.first['id'] as String;
      _facultyId = _faculty.isEmpty ? null : _faculty.first['profile_id'] as String;
    } catch (error) {
      _error = '$error';
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _save() async {
    if (_classId == null || _subjectId == null || _facultyId == null) {
      setState(() => _error = 'Choose a class, subject, and faculty member.');
      return;
    }
    try {
      await widget.api.post('/timetable', {
        'class_id': _classId,
        'subject_id': _subjectId,
        'faculty_id': _facultyId,
        'weekday': _weekday,
        'lecture_number': int.parse(_lecture.text),
        'start_time': _start.text,
        'end_time': _end.text,
        'room': _room.text.trim().isEmpty ? null : _room.text.trim(),
      });
      if (mounted) Navigator.pop(context, true);
    } catch (error) {
      setState(() => _error = '$error');
    }
  }

  @override
  void dispose() {
    _lecture.dispose();
    _start.dispose();
    _end.dispose();
    _room.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Add timetable lecture'),
        content: SizedBox(
          width: 460,
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : SingleChildScrollView(
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    if (_error != null) Text(_error!, style: const TextStyle(color: Colors.redAccent)),
                    _dropdown('Class', _classes, _classId, (value) => setState(() => _classId = value), (item) => '${item['name']} · Sem ${item['semester']} · ${item['division']}', 'id'),
                    _dropdown('Subject', _subjects, _subjectId, (value) => setState(() => _subjectId = value), (item) => '${item['code']} · ${item['name']}', 'id'),
                    _dropdown('Faculty', _faculty, _facultyId, (value) => setState(() => _facultyId = value), (item) => '${item['profiles']['full_name']} (${item['employee_number']})', 'profile_id'),
                    DropdownButtonFormField<int>(
                      value: _weekday,
                      decoration: const InputDecoration(labelText: 'Weekday'),
                      items: List.generate(7, (i) => DropdownMenuItem(value: i + 1, child: Text(const ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][i]))),
                      onChanged: (value) => setState(() => _weekday = value ?? 1),
                    ),
                    Row(children: [
                      Expanded(child: TextField(controller: _lecture, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Lecture #'))),
                      const SizedBox(width: 8),
                      Expanded(child: TextField(controller: _start, decoration: const InputDecoration(labelText: 'Start (HH:MM)'))),
                      const SizedBox(width: 8),
                      Expanded(child: TextField(controller: _end, decoration: const InputDecoration(labelText: 'End (HH:MM)'))),
                    ]),
                    TextField(controller: _room, decoration: const InputDecoration(labelText: 'Room (optional)')),
                  ]),
                ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(onPressed: _loading ? null : _save, child: const Text('Save lecture')),
        ],
      );

  Widget _dropdown(
    String label,
    List<Map<String, dynamic>> items,
    String? value,
    ValueChanged<String?> changed,
    String Function(Map<String, dynamic>) labelFor,
    String idKey,
  ) => DropdownButtonFormField<String>(
        value: value,
        decoration: InputDecoration(labelText: label),
        items: items.map((item) => DropdownMenuItem(value: item[idKey] as String, child: Text(labelFor(item), overflow: TextOverflow.ellipsis))).toList(),
        onChanged: items.isEmpty ? null : changed,
      );
}
