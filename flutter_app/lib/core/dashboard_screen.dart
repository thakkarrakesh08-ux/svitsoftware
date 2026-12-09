import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'api_client.dart';
import '../modules/attendance/attendance_screen.dart';
import '../modules/students/students_screen.dart';
import '../modules/timetable/timetable_screen.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({required this.api, super.key});

  final ApiClient api;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  Map<String, dynamic>? _profile;
  List<Map<String, dynamic>> _memberships = [];
  Map<String, dynamic>? _membership;
  String? _error;
  int _selected = 0;

  @override
  void initState() {
    super.initState();
    _loadProfile();
  }

  Future<void> _loadProfile() async {
    try {
      final response = await widget.api.get('/me') as Map<String, dynamic>;
      final memberships = List<Map<String, dynamic>>.from(response['memberships'] as List);
      if (mounted) {
        setState(() {
          _profile = Map<String, dynamic>.from(response['user'] as Map);
          _memberships = memberships;
          if (memberships.length == 1) _selectMembership(memberships.single);
        });
      }
    } catch (error) {
      if (mounted) setState(() => _error = '$error');
    }
  }

  void _selectMembership(Map<String, dynamic> membership) {
    _membership = membership;
    widget.api.roleAssignmentId = membership['id'] as String;
  }

  Future<void> _signOut() => Supabase.instance.client.auth.signOut();

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Scaffold(body: Center(child: Text(_error!)));
    }
    if (_profile == null) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (_memberships.isEmpty) {
      return const Scaffold(body: Center(child: Text('No active university role assignments are available. Contact your administrator.')));
    }
    if (_membership == null) {
      return _membershipPicker();
    }
    final profile = _profile!;
    final membership = _membership!;
    final isMobile = MediaQuery.sizeOf(context).width < 760;
    final content = switch (_selected) {
      1 => StudentsScreen(key: ValueKey(membership['id']), api: widget.api, role: membership['role'] as String),
      2 => TimetableScreen(key: ValueKey(membership['id']), api: widget.api, role: membership['role'] as String),
      3 => AttendanceScreen(key: ValueKey(membership['id']), api: widget.api, role: membership['role'] as String),
      _ => _OverviewScreen(key: ValueKey(membership['id']), api: widget.api, profile: {...profile, 'role': membership['role']}),
    };

    return Scaffold(
      appBar: AppBar(
        title: const Text('EduTrack'),
        actions: [
          if (!isMobile) Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Center(child: Text('${profile['full_name']} · ${_roleName(membership['role'] as String)}')),
          ),
          if (_memberships.length > 1)
            DropdownButton<String>(
              value: membership['id'] as String,
              underline: const SizedBox.shrink(),
              items: _memberships.map((item) => DropdownMenuItem(
                value: item['id'] as String,
                child: Text(_membershipLabel(item), overflow: TextOverflow.ellipsis),
              )).toList(),
              onChanged: (id) {
                final selected = _memberships.where((item) => item['id'] == id).first;
                setState(() {
                  _selectMembership(selected);
                  _selected = 0;
                });
              },
            ),
          IconButton(tooltip: 'Sign out', onPressed: _signOut, icon: const Icon(Icons.logout)),
        ],
      ),
      body: Row(
        children: [
          if (!isMobile)
            NavigationRail(
              selectedIndex: _selected,
              onDestinationSelected: (index) => setState(() => _selected = index),
              labelType: NavigationRailLabelType.all,
              destinations: const [
                NavigationRailDestination(icon: Icon(Icons.dashboard_outlined), label: Text('Overview')),
                NavigationRailDestination(icon: Icon(Icons.people_outline), label: Text('Students')),
                NavigationRailDestination(icon: Icon(Icons.calendar_month_outlined), label: Text('Timetable')),
                NavigationRailDestination(icon: Icon(Icons.fact_check_outlined), label: Text('Attendance')),
              ],
            ),
          Expanded(child: content),
        ],
      ),
      bottomNavigationBar: isMobile
          ? NavigationBar(
              selectedIndex: _selected,
              onDestinationSelected: (index) => setState(() => _selected = index),
              destinations: const [
                NavigationDestination(icon: Icon(Icons.dashboard_outlined), label: 'Home'),
                NavigationDestination(icon: Icon(Icons.people_outline), label: 'Students'),
                NavigationDestination(icon: Icon(Icons.calendar_month_outlined), label: 'Timetable'),
                NavigationDestination(icon: Icon(Icons.fact_check_outlined), label: 'Attendance'),
              ],
            )
          : null,
    );
  }

  String _roleName(String role) => switch (role) {
        'university_admin' => 'University administrator',
        'principal' => 'Principal',
        'hod' => 'Head of Department',
        'faculty' => 'Faculty',
        _ => 'Student',
      };

  String _membershipLabel(Map<String, dynamic> membership) {
    final scope = [
      membership['university_name'],
      membership['college_name'],
      membership['department_name'],
    ].whereType<String>().where((value) => value.isNotEmpty).join(' · ');
    return '${_roleName(membership['role'] as String)}${scope.isEmpty ? '' : ' · $scope'}';
  }

  Widget _membershipPicker() => Scaffold(
        appBar: AppBar(
          title: Text('Choose workspace · ${_profile!['full_name']}'),
          actions: [IconButton(tooltip: 'Sign out', onPressed: _signOut, icon: const Icon(Icons.logout))],
        ),
        body: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text('Select your role and college', style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 8),
            const Text('Your selection scopes this session and its database access. You can switch workspaces later.'),
            const SizedBox(height: 16),
            for (final membership in _memberships)
              Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  leading: const Icon(Icons.apartment),
                  title: Text(_roleName(membership['role'] as String)),
                  subtitle: Text([
                    membership['university_name'],
                    membership['college_name'],
                    membership['department_name'],
                  ].whereType<String>().where((value) => value.isNotEmpty).join(' · ')),
                  trailing: const Icon(Icons.arrow_forward),
                  onTap: () => setState(() => _selectMembership(membership)),
                ),
              ),
          ],
        ),
      );
}

class _OverviewScreen extends StatefulWidget {
  const _OverviewScreen({required this.api, required this.profile});

  final ApiClient api;
  final Map<String, dynamic> profile;

  @override
  State<_OverviewScreen> createState() => _OverviewScreenState();
}

class _OverviewScreenState extends State<_OverviewScreen> {
  late Future<Map<String, dynamic>> _summary;

  @override
  void initState() {
    super.initState();
    _summary = _load();
  }

  Future<Map<String, dynamic>> _load() async {
    final values = await Future.wait([
      widget.api.get('/classes'),
      widget.api.get('/timetable'),
      widget.api.get('/attendance/sessions'),
    ]);
    return {
      'classes': (values[0]['classes'] as List).length,
      'lectures': (values[1]['timetable'] as List).length,
      'sessions': (values[2]['sessions'] as List).length,
    };
  }

  @override
  Widget build(BuildContext context) => ListView(
        padding: const EdgeInsets.all(24),
        children: [
          Text('Welcome back, ${widget.profile['full_name']}', style: Theme.of(context).textTheme.headlineMedium),
          const SizedBox(height: 6),
          Text('${widget.profile['role'].toString().toUpperCase()} workspace'),
          const SizedBox(height: 24),
          FutureBuilder<Map<String, dynamic>>(
            future: _summary,
            builder: (context, snapshot) {
              if (snapshot.hasError) return Text('Unable to load dashboard: ${snapshot.error}');
              if (!snapshot.hasData) return const LinearProgressIndicator();
              final data = snapshot.data!;
              return Wrap(
                spacing: 16,
                runSpacing: 16,
                children: [
                  _MetricCard(label: 'Classes', value: '${data['classes']}', icon: Icons.class_outlined),
                  _MetricCard(label: 'Timetable lectures', value: '${data['lectures']}', icon: Icons.calendar_today_outlined),
                  _MetricCard(label: 'Submitted attendance', value: '${data['sessions']}', icon: Icons.fact_check_outlined),
                ],
              );
            },
          ),
          const SizedBox(height: 24),
          const Card(
            child: Padding(
              padding: EdgeInsets.all(20),
              child: Text('Your modules and records are secured by Supabase authentication and database row-level policies.'),
            ),
          ),
        ],
      );
}

class _MetricCard extends StatelessWidget {
  const _MetricCard({required this.label, required this.value, required this.icon});

  final String label;
  final String value;
  final IconData icon;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: 230,
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Row(
              children: [
                Icon(icon, color: Theme.of(context).colorScheme.primary),
                const SizedBox(width: 14),
                Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(value, style: Theme.of(context).textTheme.headlineSmall),
                  Text(label),
                ]),
              ],
            ),
          ),
        ),
      );
}
