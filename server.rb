#!/usr/bin/env ruby
require 'webrick'

port = (ENV['PORT'] || 8090).to_i
root = File.expand_path(__dir__)

server = WEBrick::HTTPServer.new(
  Port: port,
  DocumentRoot: root,
  BindAddress: '127.0.0.1'
)

trap('INT') { server.shutdown }
trap('TERM') { server.shutdown }

puts "PetStock Pro berjalan di http://127.0.0.1:#{port}"
server.start
