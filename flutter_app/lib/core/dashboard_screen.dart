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
  String? _error;
  int _selected = 0;
  static const _sections = ['Overview', 'Students', 'Timetable', 'Attendance'];

  @override
  void initState() {
    super.initState();
    _loadProfile();
  }

  Future<void> _loadProfile() async {
    try {
      final response = await widget.api.get('/me') as Map<String, dynamic>;
      if (mounted) setState(() => _profile = Map<String, dynamic>.from(response['user'] as Map));
    } catch (error) {
      if (mounted) setState(() => _error = '$error');
    }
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
    final profile = _profile!;
    final isMobile = MediaQuery.sizeOf(context).width < 760;
    final content = switch (_selected) {
      1 => StudentsScreen(api: widget.api, role: profile['role'] as String),
      2 => TimetableScreen(api: widget.api, role: profile['role'] as String),
      3 => AttendanceScreen(api: widget.api, role: profile['role'] as String),
      _ => _OverviewScreen(api: widget.api, profile: profile),
    };

    return Scaffold(
      appBar: AppBar(
        title: const Text('EduTrack'),
        actions: [
          if (!isMobile) Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Center(child: Text('${profile['full_name']} · ${_roleName(profile['role'] as String)}')),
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
        'admin' => 'Administrator',
        'principal' => 'Principal',
        'hod' => 'Head of Department',
        _ => 'Faculty',
      };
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
