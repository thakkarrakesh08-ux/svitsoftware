import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'core/app.dart';
import 'core/config.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  if (supabaseUrl.isEmpty || supabaseAnonKey.isEmpty || apiUrl.isEmpty) {
    runApp(const ConfigurationApp());
    return;
  }
  await Supabase.initialize(url: supabaseUrl, anonKey: supabaseAnonKey);
  runApp(const EduTrackApp());
}

class ConfigurationApp extends StatelessWidget {
  const ConfigurationApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'EduTrack setup',
        theme: ThemeData.dark(useMaterial3: true),
        home: const Scaffold(
          body: Center(
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Text(
                'Configuration required. Build with --dart-define=SUPABASE_URL=... '
                '--dart-define=SUPABASE_ANON_KEY=... --dart-define=EDUTRACK_API_URL=...',
                textAlign: TextAlign.center,
              ),
            ),
          ),
        ),
      );
}
