using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;

internal static class Launcher
{
    private static readonly Assembly Assets = Assembly.GetExecutingAssembly();

    private static TcpListener Listen(int port)
    {
        var listener = new TcpListener(IPAddress.Loopback, port);
        listener.Server.ExclusiveAddressUse = true;
        listener.Start();
        return listener;
    }

    private static void Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        TcpListener listener;
        try { listener = Listen(4180); }
        catch (SocketException) { listener = Listen(0); }

        string address = listener.LocalEndpoint.ToString();
        string url = "http://" + address + "/";
        Console.WriteLine("Форма 3D — " + url);
        Console.WriteLine("Оставьте окно открытым. Ctrl+C останавливает редактор.");
        if (Array.IndexOf(args, "-no-browser") < 0)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception) { Console.WriteLine("Откройте в браузере: " + url); }
        }
        while (true)
        {
            TcpClient client = listener.AcceptTcpClient();
            ThreadPool.QueueUserWorkItem(_ => Serve(client, address));
        }
    }

    private static void Serve(TcpClient client, string address)
    {
        using (client)
        {
            try
            {
                client.ReceiveTimeout = 5000;
                client.SendTimeout = 5000;
                NetworkStream stream = client.GetStream();
                string[] request = ReadHeaders(stream);
                if (request == null) return;
                string[] parts = request[0].Split(' ');
                bool head = parts[0] == "HEAD";
                if (parts.Length != 3 || !Array.Exists(request, line => string.Equals(line, "Host: " + address, StringComparison.OrdinalIgnoreCase)))
                {
                    Reply(stream, "400 Bad Request", null, "text/plain", head);
                    return;
                }
                if (parts[0] != "GET" && !head)
                {
                    Reply(stream, "405 Method Not Allowed", null, "text/plain", false);
                    return;
                }
                string path = parts[1].Split('?')[0];
                if (path == "/") path = "/index.html";
                using (Stream file = Assets.GetManifestResourceStream("site" + path))
                {
                    Reply(stream, file == null ? "404 Not Found" : "200 OK", file, Mime(path), head);
                }
            }
            catch (IOException) { }
            catch (SocketException) { }
        }
    }

    private static string[] ReadHeaders(Stream stream)
    {
        var bytes = new byte[16384];
        for (int i = 0; i < bytes.Length; i++)
        {
            int value = stream.ReadByte();
            if (value < 0) return null;
            bytes[i] = (byte)value;
            if (i >= 3 && bytes[i - 3] == 13 && bytes[i - 2] == 10 && bytes[i - 1] == 13 && bytes[i] == 10)
                return Encoding.ASCII.GetString(bytes, 0, i - 3).Split(new[] { "\r\n" }, StringSplitOptions.None);
        }
        return null;
    }

    private static string Mime(string path)
    {
        int dot = path.LastIndexOf('.');
        switch (dot < 0 ? "" : path.Substring(dot))
        {
            case ".html": return "text/html; charset=utf-8";
            case ".js": return "text/javascript; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".webp": return "image/webp";
            case ".png": return "image/png";
            case ".webmanifest": return "application/manifest+json";
            case ".svg": return "image/svg+xml";
            default: return "application/octet-stream";
        }
    }

    private static void Reply(NetworkStream connection, string status, Stream file, string mime, bool head)
    {
        string headers = "HTTP/1.1 " + status + "\r\nContent-Length: " + (file == null ? 0 : file.Length)
            + "\r\nContent-Type: " + mime + "\r\nConnection: close\r\nCache-Control: no-cache\r\n"
            + "X-Content-Type-Options: nosniff\r\n\r\n";
        byte[] bytes = Encoding.ASCII.GetBytes(headers);
        connection.Write(bytes, 0, bytes.Length);
        if (file != null && !head) file.CopyTo(connection);
    }
}
