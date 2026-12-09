import 'package:flutter/material.dart';

import '../../core/api_client.dart';

class StudentsScreen extends StatefulWidget {
  const StudentsScreen({required this.api, required this.role, super.key});

  final ApiClient api;
  final String role;

  @override
  State<StudentsScreen> createState() => _StudentsScreenState();
}

class _StudentsScreenState extends State<StudentsScreen> {
  List<Map<String, dynamic>> _classes = [];
  List<Map<String, dynamic>> _students = [];
  String? _classId;
  String? _error;
  bool _loading = true;

  bool get _canManage => widget.role == 'university_admin' || widget.role == 'principal' || widget.role == 'hod';

  @override
  void initState() {
    super.initState();
    _loadClasses();
  }

  Future<void> _loadClasses() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final result = await widget.api.get('/classes') as Map<String, dynamic>;
      _classes = List<Map<String, dynamic>>.from(result['classes'] as List);
      if (_classes.isNotEmpty) {
        _classId ??= _classes.first['id'] as String;
        await _loadStudents();
      } else {
        _students = [];
      }
    } catch (error) {
      _error = '$error';
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadStudents() async {
    if (_classId == null) return;
    try {
      final result = await widget.api.get('/students', query: {'class_id': _classId!}) as Map<String, dynamic>;
      _students = List<Map<String, dynamic>>.from(result['students'] as List);
      _error = null;
    } catch (error) {
      _error = '$error';
    }
    if (mounted) setState(() {});
  }

  Future<void> _addStudent() async {
    final selectedClass = _classId;
    if (selectedClass == null) return;
    final values = await showDialog<Map<String, String>>(
      context: context,
      builder: (context) => const _StudentDialog(),
    );
    if (values == null) return;
    try {
      await widget.api.post('/students', {
        'class_id': selectedClass,
        'roll_number': values['roll']!,
        'full_name': values['name']!,
        'enrollment_number': values['enrollment'],
      });
      await _loadStudents();
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
    }
  }

  @override
  Widget build(BuildContext context) => ListView(
        padding: const EdgeInsets.all(24),
        children: [
          Row(
            children: [
              Expanded(child: Text('Student master', style: Theme.of(context).textTheme.headlineSmall)),
              if (_canManage) FilledButton.icon(onPressed: _classId == null ? null : _addStudent, icon: const Icon(Icons.person_add_alt), label: const Text('Add student')),
            ],
          ),
          const SizedBox(height: 16),
          if (_classes.isNotEmpty)
            DropdownButtonFormField<String>(
              value: _classId,
              decoration: const InputDecoration(labelText: 'Class · semester · division'),
              items: _classes.map((item) => DropdownMenuItem(
                value: item['id'] as String,
                child: Text('${item['name']} · Sem ${item['semester']} · ${item['division']}'),
              )).toList(),
              onChanged: (value) async {
                setState(() => _classId = value);
                await _loadStudents();
              },
            ),
          const SizedBox(height: 16),
          if (_loading) const LinearProgressIndicator(),
          if (_error != null) Text(_error!, style: const TextStyle(color: Colors.redAccent)),
          if (!_loading && _classes.isEmpty) const Text('No accessible classes are configured.'),
          if (_students.isNotEmpty)
            Card(
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  columns: const [
                    DataColumn(label: Text('Roll number')),
                    DataColumn(label: Text('Student')),
                    DataColumn(label: Text('Enrollment number')),
                  ],
                  rows: _students.map((student) => DataRow(cells: [
                    DataCell(Text('${student['roll_number']}')),
                    DataCell(Text('${student['full_name']}')),
                    DataCell(Text('${student['enrollment_number'] ?? '—'}')),
                  ])).toList(),
                ),
              ),
            ),
          if (!_loading && _classId != null && _students.isEmpty && _error == null)
            const Padding(padding: EdgeInsets.all(16), child: Text('No active students are registered in this class.')),
        ],
      );
}

class _StudentDialog extends StatefulWidget {
  const _StudentDialog();

  @override
  State<_StudentDialog> createState() => _StudentDialogState();
}

class _StudentDialogState extends State<_StudentDialog> {
  final _formKey = GlobalKey<FormState>();
  final _roll = TextEditingController();
  final _name = TextEditingController();
  final _enrollment = TextEditingController();

  @override
  void dispose() {
    _roll.dispose();
    _name.dispose();
    _enrollment.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Add student'),
        content: Form(
          key: _formKey,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            TextFormField(controller: _roll, decoration: const InputDecoration(labelText: 'Roll number'), validator: _required),
            const SizedBox(height: 12),
            TextFormField(controller: _name, decoration: const InputDecoration(labelText: 'Full name'), validator: _required),
            const SizedBox(height: 12),
            TextFormField(controller: _enrollment, decoration: const InputDecoration(labelText: 'Enrollment number (optional)')),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(
            onPressed: () {
              if (_formKey.currentState!.validate()) {
                Navigator.pop(context, {
                  'roll': _roll.text.trim(),
                  'name': _name.text.trim(),
                  'enrollment': _enrollment.text.trim(),
                });
              }
            },
            child: const Text('Save student'),
          ),
        ],
      );

  String? _required(String? value) => value == null || value.trim().isEmpty ? 'Required' : null;
}
