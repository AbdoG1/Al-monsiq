import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';

const api = 'https://YOUR-SERVER.com/api'; // غيّره لعنوان السيرفر
String? token;

Future<dynamic> call(String m, String p, [Map? body]) async {
  final req = http.Request(m, Uri.parse('$api$p'))..headers['Content-Type'] = 'application/json';
  if (body != null) req.body = jsonEncode(body);
  if (token != null) req.headers['Authorization'] = 'Bearer $token';
  final res = await http.Response.fromStream(await req.send());
  final data = jsonDecode(utf8.decode(res.bodyBytes));
  if (res.statusCode >= 400) throw (data['error'] ?? 'خطأ');
  return data;
}

Future<void> registerPush() async {
  final fm = FirebaseMessaging.instance;
  await fm.requestPermission();
  final t = await fm.getToken();
  if (t != null) await call('POST', '/fcm', {'token': t});
  fm.onTokenRefresh.listen((n) => call('POST', '/fcm', {'token': n}));
}

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp();
  token = (await SharedPreferences.getInstance()).getString('t');
  runApp(const App());
}

class App extends StatefulWidget {
  const App({super.key});
  @override
  State<App> createState() => _AppState();
}

class _AppState extends State<App> {
  void refresh() => setState(() {});
  @override
  Widget build(BuildContext c) => MaterialApp(
        debugShowCheckedModeBanner: false,
        title: 'المنسق',
        theme: ThemeData(colorSchemeSeed: const Color(0xFF0E9A86), useMaterial3: true),
        builder: (c, w) => Directionality(textDirection: TextDirection.rtl, child: w!),
        home: token == null ? AuthPage(onDone: refresh) : HomePage(onLogout: refresh),
      );
}

class AuthPage extends StatefulWidget {
  final VoidCallback onDone;
  const AuthPage({super.key, required this.onDone});
  @override
  State<AuthPage> createState() => _AuthPageState();
}

class _AuthPageState extends State<AuthPage> {
  final no = TextEditingController(), name = TextEditingController(), pw = TextEditingController();
  bool reg = false;
  int year = 1;
  String err = '';

  Future<void> submit() async {
    try {
      final d = await call('POST', reg ? '/register' : '/login', {
        'student_no': no.text, 'password': pw.text,
        if (reg) 'name': name.text, if (reg) 'year': year,
      });
      token = d['token'];
      (await SharedPreferences.getInstance()).setString('t', token!);
      registerPush();
      widget.onDone();
    } catch (e) {
      setState(() => err = '$e');
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
        body: SafeArea(
          child: ListView(padding: const EdgeInsets.all(20), children: [
            const SizedBox(height: 30),
            Text('المنسق', style: Theme.of(c).textTheme.displaySmall?.copyWith(fontWeight: FontWeight.bold)),
            const Text('نتيجتك وجدولك في مكان واحد'),
            const SizedBox(height: 24),
            TextField(controller: no, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'رقم الجواز', border: OutlineInputBorder())),
            if (reg) ...[
              const SizedBox(height: 12),
              TextField(controller: name, decoration: const InputDecoration(labelText: 'الاسم الكامل', border: OutlineInputBorder())),
              const SizedBox(height: 12),
              DropdownButtonFormField<int>(
                value: year,
                decoration: const InputDecoration(labelText: 'الفرقة', border: OutlineInputBorder()),
                items: [for (var i = 1; i <= 6; i++) DropdownMenuItem(value: i, child: Text('الفرقة $i'))],
                onChanged: (v) => year = v ?? 1,
              ),
            ],
            const SizedBox(height: 12),
            TextField(controller: pw, obscureText: true, decoration: const InputDecoration(labelText: 'كلمة المرور', border: OutlineInputBorder())),
            const SizedBox(height: 8),
            Text(err, style: const TextStyle(color: Colors.red)),
            FilledButton(onPressed: submit, child: Text(reg ? 'إنشاء الحساب' : 'دخول')),
            TextButton(onPressed: () => setState(() { reg = !reg; err = ''; }), child: Text(reg ? 'لديك حساب؟ سجّل الدخول' : 'ليس لديك حساب؟ أنشئ حساباً')),
          ]),
        ),
      );
}

class HomePage extends StatefulWidget {
  final VoidCallback onLogout;
  const HomePage({super.key, required this.onLogout});
  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  int tab = 0;
  final subject = TextEditingController();

  @override
  void initState() {
    super.initState();
    registerPush();
    call('GET', '/me').then((m) => subject.text = m['current_subject'] ?? '');
  }

  Widget list(String path, Widget Function(Map) row, String empty) => FutureBuilder(
        future: call('GET', path),
        builder: (c, s) {
          if (!s.hasData) return const Center(child: CircularProgressIndicator());
          final items = (s.data as List).cast<Map>();
          if (items.isEmpty) return Center(child: Text(empty));
          return ListView(padding: const EdgeInsets.all(12), children: items.map(row).toList());
        },
      );

  Widget resultRow(Map r) {
    final p = (double.parse('${r['grade']}') / double.parse('${r['max_grade']}'));
    final col = p >= .75 ? Colors.teal : p >= .5 ? Colors.amber.shade700 : Colors.red;
    return Card(
      child: ListTile(
        title: Text(r['subject'], style: const TextStyle(fontWeight: FontWeight.bold)),
        subtitle: Text(r['term']),
        trailing: SizedBox(
          width: 150,
          child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
            Text('${r['grade']} / ${r['max_grade']}  '),
            Stack(alignment: Alignment.center, children: [
              CircularProgressIndicator(value: p, color: col, backgroundColor: Colors.black12),
              Text('${(p * 100).round()}', style: const TextStyle(fontSize: 11)),
            ]),
          ]),
        ),
      ),
    );
  }

  Widget schedRow(Map s) => Card(
        child: ListTile(
          title: Text(s['subject'], style: const TextStyle(fontWeight: FontWeight.bold)),
          subtitle: Text('${s['day']}  ${s['start_time']}${s['end_time'] == '' ? '' : ' - ${s['end_time']}'}'),
          trailing: Text(s['place'] ?? ''),
        ),
      );

  Widget account() => ListView(padding: const EdgeInsets.all(16), children: [
        const Text('المادة التي تدرسها الآن (لرسالتك التحفيزية اليومية)'),
        const SizedBox(height: 8),
        TextField(controller: subject, decoration: const InputDecoration(border: OutlineInputBorder(), hintText: 'مثال: التشريح')),
        const SizedBox(height: 8),
        FilledButton(
          onPressed: () async {
            await call('PUT', '/me', {'current_subject': subject.text});
            if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('تم الحفظ')));
          },
          child: const Text('حفظ المادة'),
        ),
        OutlinedButton(
          onPressed: () async {
            (await SharedPreferences.getInstance()).remove('t');
            token = null;
            widget.onLogout();
          },
          child: const Text('تسجيل الخروج'),
        ),
      ]);

  @override
  Widget build(BuildContext c) => Scaffold(
        appBar: AppBar(title: const Text('المنسق')),
        body: [
          list('/results', resultRow, 'لم تظهر نتيجتك بعد. سيصلك إشعار فور نزولها.'),
          list('/schedule', schedRow, 'لم يُضَف جدول فرقتك بعد.'),
          account(),
        ][tab],
        bottomNavigationBar: NavigationBar(
          selectedIndex: tab,
          onDestinationSelected: (i) => setState(() => tab = i),
          destinations: const [
            NavigationDestination(icon: Icon(Icons.school), label: 'النتائج'),
            NavigationDestination(icon: Icon(Icons.calendar_month), label: 'الجدول'),
            NavigationDestination(icon: Icon(Icons.person), label: 'حسابي'),
          ],
        ),
      );
}
