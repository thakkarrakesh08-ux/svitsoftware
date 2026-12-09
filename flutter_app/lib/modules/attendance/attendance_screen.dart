import 'package:flutter/material.dart';

import '../../core/api_client.dart';

const _statusColors = {
  'present': Color(0xFF42D392),
  'absent': Color(0xFFFF6577),
  'late': Color(0xFFFFA940),
  'on_leave': Color(0xFF61A9FF),
};

const _statusLabels = {
  'present': 'Present',
  'absent': 'Absent',
  'late': 'Late',
  'on_leave': 'On Leave',
};

class AttendanceScreen extends StatefulWidget {
  const AttendanceScreen({required this.api, required this.role, super.key});

  final ApiClient api;
  final String role;

  @override
  State<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends State<AttendanceScreen> {
  List<Map<String, dynamic>> _timetable = [];
  List<Map<String, dynamic>> _students = [];
  List<Map<String, dynamic>> _sessions = [];
  List<Map<String, dynamic>> _corrections = [];
  List<Map<String, dynamic>> _auditLogs = [];
  final Map<String, String> _marks = {};
  String? _selectedTimetable;
  String _filter = 'all';
  DateTime _date = DateTime.now();
  late DateTime _reportFrom;
  late DateTime _reportTo;
  String? _error;
  bool _loading = true;
  bool _saving = false;

  bool get _isFaculty => widget.role == 'faculty';
  Map<String, dynamic>? get _existingSession {
    for (final session in _sessions) {
      if (session['timetable_id'] == _selectedTimetable
          && session['attendance_date'] == _date.toIso8601String().substring(0, 10)) {
        return session;
      }
    }
    return null;
  }

  List<Map<String, dynamic>> get _visibleStudents => _students.where((student) {
        return _filter == 'all' || _marks[student['id']] == _filter;
      }).toList();

  Map<String, dynamic>? _findTimetable(String? id) {
    if (id == null) return null;
    for (final item in _timetable) {
      if (item['id'] == id) return item;
    }
    return null;
  }

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _reportFrom = DateTime(now.year, now.month, 1);
    _reportTo = now;
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final requests = <Future<dynamic>>[
        widget.api.get('/timetable'),
        widget.api.get('/attendance/sessions'),
      ];
      if (!_isFaculty) {
        requests.add(widget.api.get('/attendance/corrections', query: {'status': 'pending'}));
        requests.add(widget.api.get('/attendance/audit'));
      }
      final values = await Future.wait(requests);
      _timetable = List<Map<String, dynamic>>.from(values[0]['timetable'] as List);
      _sessions = List<Map<String, dynamic>>.from(values[1]['sessions'] as List);
      if (!_isFaculty) {
        _corrections = List<Map<String, dynamic>>.from(values[2]['requests'] as List);
        _auditLogs = List<Map<String, dynamic>>.from(values[3]['audit_logs'] as List);
      }
      if (_isFaculty && _timetable.isNotEmpty) {
        _selectedTimetable ??= _timetable.first['id'] as String;
        await _loadStudents();
      }
    } catch (error) {
      _error = '$error';
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadStudents() async {
    final item = _findTimetable(_selectedTimetable);
    if (item == null) return;
    try {
      final result = await widget.api.get('/students', query: {'class_id': item['class_id'] as String}) as Map<String, dynamic>;
      _students = List<Map<String, dynamic>>.from(result['students'] as List);
      _marks.clear();
    } catch (error) {
      _error = '$error';
    }
  }

  Future<void> _submit() async {
    if (_selectedTimetable == null || _students.isEmpty) return;
    if (_marks.length != _students.length) {
      setState(() => _error = 'Mark every student before submitting attendance.');
      return;
    }
    final accepted = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Submit and lock attendance?'),
        content: const Text('Submitted attendance cannot be edited. Changes require an HOD or Principal-approved correction request.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Review')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Submit & lock')),
        ],
      ),
    );
    if (accepted != true) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.api.post('/attendance/submit', {
        'timetable_id': _selectedTimetable,
        'attendance_date': _date.toIso8601String().substring(0, 10),
        'records': _students.map((student) => {
          'student_id': student['id'],
          'status': _marks[student['id']],
        }).toList(),
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Attendance submitted and locked.')));
        _marks.clear();
        await _load();
      }
    } catch (error) {
      setState(() => _error = '$error');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _requestCorrection(Map<String, dynamic> record) async {
    final nextStatus = await showDialog<String>(
      context: context,
      builder: (context) => const _CorrectionDialog(),
    );
    if (nextStatus == null) return;
    final reasonController = TextEditingController();
    final reason = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Correction reason'),
        content: TextField(controller: reasonController, minLines: 2, maxLines: 4, decoration: const InputDecoration(hintText: 'Explain the requested change')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(context, reasonController.text.trim()), child: const Text('Send request')),
        ],
      ),
    );
    reasonController.dispose();
    if (reason == null) return;
    if (reason.length < 5) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enter a reason with at least five characters.')));
      return;
    }
    try {
      await widget.api.post('/attendance/corrections', {
        'student_attendance_id': record['id'],
        'requested_status': nextStatus,
        'reason': reason,
      });
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Correction request submitted.')));
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
    }
  }

  Future<void> _chooseDate() async {
    final value = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime(2000),
      lastDate: DateTime.now(),
    );
    if (value != null) setState(() => _date = value);
  }

  Future<void> _chooseReportDate(bool isStart) async {
    final value = await showDatePicker(
      context: context,
      initialDate: isStart ? _reportFrom : _reportTo,
      firstDate: DateTime(2000),
      lastDate: DateTime.now(),
    );
    if (value == null) return;
    setState(() {
      if (isStart) {
        _reportFrom = value;
        if (_reportFrom.isAfter(_reportTo)) _reportTo = value;
      } else {
        _reportTo = value;
        if (_reportTo.isBefore(_reportFrom)) _reportFrom = value;
      }
    });
  }

  Future<void> _showReport() async {
    try {
      final query = <String, String>{
        'from': _reportFrom.toIso8601String().substring(0, 10),
        'to': _reportTo.toIso8601String().substring(0, 10),
      };
      final item = _findTimetable(_selectedTimetable);
      if (_isFaculty && item != null) query['class_id'] = item['class_id'] as String;
      final result = await widget.api.get('/attendance/reports', query: query) as Map<String, dynamic>;
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (context) => _AttendanceReportDialog(
          reports: List<Map<String, dynamic>>.from(result['reports'] as List),
        ),
      );
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
    }
  }

  @override
  Widget build(BuildContext context) => ListView(
        padding: const EdgeInsets.all(24),
        children: [
          Text(_isFaculty ? 'Lecture-wise attendance' : 'Attendance monitoring', style: Theme.of(context).textTheme.headlineSmall),
          const SizedBox(height: 8),
          Text(_isFaculty ? 'Select an assigned lecture, mark the complete roster, then submit and lock.' : 'Submitted attendance is visible according to your role and department.'),
          const SizedBox(height: 20),
          Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            OutlinedButton.icon(
              onPressed: () => _chooseReportDate(true),
              icon: const Icon(Icons.date_range),
              label: Text('From ${_reportFrom.toIso8601String().substring(0, 10)}'),
            ),
            OutlinedButton.icon(
              onPressed: () => _chooseReportDate(false),
              icon: const Icon(Icons.event),
              label: Text('To ${_reportTo.toIso8601String().substring(0, 10)}'),
            ),
            FilledButton.icon(onPressed: _showReport, icon: const Icon(Icons.bar_chart), label: const Text('Generate reports')),
          ]),
          const SizedBox(height: 16),
          if (_isFaculty && _timetable.isNotEmpty)
            LayoutBuilder(builder: (context, constraints) {
              final item = _findTimetable(_selectedTimetable);
              return Wrap(
                spacing: 12,
                runSpacing: 12,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  SizedBox(
                    width: constraints.maxWidth > 650 ? 420 : constraints.maxWidth,
                    child: DropdownButtonFormField<String>(
                      value: _selectedTimetable,
                      decoration: const InputDecoration(labelText: 'Class · subject · lecture'),
                      items: _timetable.map((entry) {
                        final cls = entry['classes'] as Map<String, dynamic>;
                        final subject = entry['subjects'] as Map<String, dynamic>;
                        return DropdownMenuItem(
                          value: entry['id'] as String,
                          child: Text('${cls['name']} Sem ${cls['semester']} ${cls['division']} · ${subject['name']} · L${entry['lecture_number']}', overflow: TextOverflow.ellipsis),
                        );
                      }).toList(),
                      onChanged: (value) async {
                        setState(() {
                          _selectedTimetable = value;
                          _marks.clear();
                        });
                        await _loadStudents();
                        if (mounted) setState(() {});
                      },
                    ),
                  ),
                  OutlinedButton.icon(onPressed: _chooseDate, icon: const Icon(Icons.event), label: Text(_date.toIso8601String().substring(0, 10))),
                  if (item != null) Text('Lecture ${item['lecture_number']}'),
                ],
              );
            }),
          if (_loading) const LinearProgressIndicator(),
          if (_error != null) Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(_error!, style: const TextStyle(color: Colors.redAccent))),
          if (_isFaculty && !_loading && _timetable.isEmpty) const Text('No assigned lectures are available for attendance.'),
          if (_isFaculty && _existingSession != null) ...[
            Card(
              child: ListTile(
                leading: const Icon(Icons.lock, color: Colors.orangeAccent),
                title: const Text('Attendance submitted and locked'),
                subtitle: Text('A session already exists for ${_date.toIso8601String().substring(0, 10)}.'),
                trailing: TextButton(
                  onPressed: () => _viewRecords(_existingSession!['id'] as String),
                  child: const Text('View / request correction'),
                ),
              ),
            ),
          ],
          if (_isFaculty && _students.isNotEmpty && _existingSession == null) ...[
            const SizedBox(height: 20),
            Wrap(spacing: 10, runSpacing: 10, children: [
              _CountCard(title: 'Total students', count: _students.length, color: Colors.white),
              for (final status in _statusLabels.keys)
                _CountCard(title: _statusLabels[status]!, count: _students.where((student) => _marks[student['id']] == status).length, color: _statusColors[status]!),
            ]),
            const SizedBox(height: 18),
            Wrap(
              spacing: 8,
              children: [
                _filterChip('All', 'all'),
                for (final status in _statusLabels.keys) _filterChip(_statusLabels[status]!, status),
              ],
            ),
            const SizedBox(height: 12),
            Card(
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  columns: const [
                    DataColumn(label: Text('Roll')),
                    DataColumn(label: Text('Student name')),
                    DataColumn(label: Text('Attendance status')),
                  ],
                  rows: _visibleStudents.map((student) => DataRow(cells: [
                    DataCell(Text('${student['roll_number']}')),
                    DataCell(Text('${student['full_name']}')),
                    DataCell(Wrap(
                      spacing: 6,
                      children: _statusLabels.keys.map((status) => ChoiceChip(
                        label: Text(_statusLabels[status]!),
                        selected: _marks[student['id']] == status,
                        selectedColor: _statusColors[status],
                        onSelected: (selected) => setState(() {
                          if (selected) _marks[student['id'] as String] = status;
                        }),
                      )).toList(),
                    )),
                  ])).toList(),
                ),
              ),
            ),
            const SizedBox(height: 16),
            Align(
              alignment: Alignment.centerRight,
              child: FilledButton.icon(
                onPressed: _saving ? null : _submit,
                icon: _saving ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.lock),
                label: const Text('Submit & lock attendance'),
              ),
            ),
            const SizedBox(height: 24),
          ],
          if (_isFaculty && _sessions.isNotEmpty) ...[
            const SizedBox(height: 24),
            Text('Submitted lecture history', style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 8),
            ..._sessions.map((session) {
              final timetable = session['timetables'] as Map<String, dynamic>;
              final cls = timetable['classes'] as Map<String, dynamic>;
              final subject = timetable['subjects'] as Map<String, dynamic>;
              return Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  leading: const Icon(Icons.lock_outline),
                  title: Text('${subject['name']} · ${cls['name']} Sem ${cls['semester']} ${cls['division']}'),
                  subtitle: Text('${session['attendance_date']} · Lecture ${timetable['lecture_number']}'),
                  trailing: TextButton(
                    onPressed: () => _viewRecords(session['id'] as String),
                    child: const Text('Request correction'),
                  ),
                ),
              );
            }),
          ],
          if (!_isFaculty) ...[
            const SizedBox(height: 12),
            if (widget.role == 'hod' || widget.role == 'principal' || widget.role == 'university_admin') ...[
              Text('Pending correction requests', style: Theme.of(context).textTheme.titleLarge),
              const SizedBox(height: 8),
              if (_corrections.isEmpty && !_loading) const Text('No pending attendance corrections.'),
              ..._corrections.map(_correctionCard),
              const SizedBox(height: 16),
              Text('Approved correction audit', style: Theme.of(context).textTheme.titleLarge),
              const SizedBox(height: 8),
              ..._auditLogs.map(_auditCard),
            ],
            if (_sessions.isEmpty && !_loading) const Text('No submitted attendance sessions are available.'),
            ..._sessions.map((session) {
              final timetable = session['timetables'] as Map<String, dynamic>;
              final cls = timetable['classes'] as Map<String, dynamic>;
              final subject = timetable['subjects'] as Map<String, dynamic>;
              return Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  leading: const Icon(Icons.lock_outline),
                  title: Text('${subject['name']} · ${cls['name']} Sem ${cls['semester']} ${cls['division']}'),
                  subtitle: Text('${session['attendance_date']} · Lecture ${timetable['lecture_number']}'),
                  trailing: TextButton(
                    onPressed: () => _viewRecords(session['id'] as String),
                    child: const Text('View roster'),
                  ),
                ),
              );
            }),
          ],
        ],
      );

  Widget _correctionCard(Map<String, dynamic> request) {
    final attendance = request['student_attendance'] as Map<String, dynamic>;
    final student = attendance['students'] as Map<String, dynamic>;
    final session = attendance['attendance_sessions'] as Map<String, dynamic>;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${student['roll_number']} · ${student['full_name']} · ${_statusLabels[request['requested_status']]}'),
          const SizedBox(height: 4),
          Text('${session['attendance_date']} · ${request['reason']}'),
          const SizedBox(height: 10),
          Wrap(spacing: 8, children: [
            OutlinedButton(
              onPressed: () => _reviewCorrection(request['id'] as String, 'rejected'),
              child: const Text('Reject'),
            ),
            FilledButton(
              onPressed: () => _reviewCorrection(request['id'] as String, 'approved'),
              child: const Text('Approve correction'),
            ),
          ]),
        ]),
      ),
    );
  }

  Widget _auditCard(Map<String, dynamic> audit) {
    final attendance = audit['student_attendance'] as Map<String, dynamic>;
    final student = attendance['students'] as Map<String, dynamic>;
    final session = attendance['attendance_sessions'] as Map<String, dynamic>;
    final actor = audit['actor'] as Map<String, dynamic>;
    final original = audit['original_status'] as String;
    final modified = audit['modified_status'] as String;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: ListTile(
        title: Text('${student['roll_number']} · ${student['full_name']}'),
        subtitle: Text('${session['attendance_date']} · ${_statusLabels[original]} → ${_statusLabels[modified]}'),
        trailing: Text('By ${actor['full_name']}'),
      ),
    );
  }

  Future<void> _reviewCorrection(String id, String decision) async {
    final accepted = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('${decision == 'approved' ? 'Approve' : 'Reject'} correction?'),
        content: Text(decision == 'approved'
            ? 'The attendance record will be updated and an audit entry will preserve both statuses.'
            : 'The attendance record will remain unchanged.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(decision == 'approved' ? 'Approve' : 'Reject')),
        ],
      ),
    );
    if (accepted != true) return;
    try {
      await widget.api.patch('/attendance/corrections/$id', {'decision': decision});
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Correction $decision.')));
        await _load();
      }
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
    }
  }

  Widget _filterChip(String label, String key) => FilterChip(
        label: Text(label),
        selected: _filter == key,
        onSelected: (_) => setState(() => _filter = key),
      );

  Future<void> _viewRecords(String sessionId) async {
    try {
      final result = await widget.api.get('/attendance/sessions/$sessionId/records') as Map<String, dynamic>;
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (context) => _SessionRecordsDialog(
          records: List<Map<String, dynamic>>.from(result['records'] as List),
          canRequestCorrection: _isFaculty,
          onRequestCorrection: _requestCorrection,
        ),
      );
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
    }
  }
}

class _CountCard extends StatelessWidget {
  const _CountCard({required this.title, required this.count, required this.color});

  final String title;
  final int count;
  final Color color;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: 155,
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('$count', style: Theme.of(context).textTheme.headlineSmall?.copyWith(color: color)),
              Text(title),
            ]),
          ),
        ),
      );
}

class _SessionRecordsDialog extends StatelessWidget {
  const _SessionRecordsDialog({
    required this.records,
    required this.canRequestCorrection,
    required this.onRequestCorrection,
  });

  final List<Map<String, dynamic>> records;
  final bool canRequestCorrection;
  final Future<void> Function(Map<String, dynamic>) onRequestCorrection;

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Submitted attendance · locked'),
        content: SizedBox(
          width: 540,
          child: ListView(
            shrinkWrap: true,
            children: records.map((record) {
              final student = record['students'] as Map<String, dynamic>;
              final status = record['status'] as String;
              return ListTile(
                title: Text('${student['roll_number']} · ${student['full_name']}'),
                subtitle: Text(_statusLabels[status] ?? status, style: TextStyle(color: _statusColors[status])),
                trailing: canRequestCorrection ? IconButton(
                  tooltip: 'Request correction',
                  onPressed: () => onRequestCorrection(record),
                  icon: const Icon(Icons.edit_note),
                ) : null,
              );
            }).toList(),
          ),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close'))],
      );
}

class _CorrectionDialog extends StatelessWidget {
  const _CorrectionDialog();

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Request attendance correction'),
        content: const Text('Choose the status requested for the selected student. You will be asked for a reason next.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          for (final status in _statusLabels.keys)
            TextButton(
              onPressed: () => Navigator.pop(context, status),
              child: Text(_statusLabels[status]!, style: TextStyle(color: _statusColors[status])),
            ),
        ],
      );
}

class _AttendanceReportDialog extends StatelessWidget {
      const _AttendanceReportDialog({required this.reports});

      final List<Map<String, dynamic>> reports;

      @override
      Widget build(BuildContext context) {
        const kinds = {
          'student': 'Student-wise',
          'faculty': 'Faculty-wise',
          'subject': 'Subject-wise',
          'monthly': 'Monthly',
        };
        return AlertDialog(
          title: const Text('Attendance reports'),
          content: SizedBox(
            width: 650,
            child: ListView(
              shrinkWrap: true,
              children: [
                for (final entry in kinds.entries)
                  ExpansionTile(
                    title: Text(entry.value),
                    children: reports.where((report) => report['report_type'] == entry.key).map((report) {
                      final total = (report['present_count'] as num).toInt()
                          + (report['absent_count'] as num).toInt()
                          + (report['late_count'] as num).toInt()
                          + (report['on_leave_count'] as num).toInt();
                      final attended = (report['present_count'] as num).toInt() + (report['late_count'] as num).toInt();
                      final eligible = total - (report['on_leave_count'] as num).toInt();
                      final percentage = eligible == 0 ? 0 : (100 * attended / eligible).round();
                      return ListTile(
                        title: Text('${report['entity_label']}'),
                        subtitle: Text('${report['lecture_count']} lectures · P ${report['present_count']} · '
                            'A ${report['absent_count']} · L ${report['late_count']} · Leave ${report['on_leave_count']}'),
                        trailing: entry.key == 'student' ? Text('$percentage%') : null,
                      );
                    }).toList(),
                  ),
              ],
            ),
          ),
          actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close'))],
        );
      }
}
