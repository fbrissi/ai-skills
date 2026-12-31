<?php

declare(strict_types=1);

namespace Fernway\CourierQueue;

final readonly class Envelope
{
    private function __construct(public string $target, public string $body, public int $flags)
    {
    }

    public static function wrap(Message $message, int $attempts): self
    {
        return new self($message->target, $message->body, Flags::pack($attempts, durable: true));
    }
}
